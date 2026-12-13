import {expect,test,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {monitor,poolFor,seedIdentity} from './helpers/account-acceptance';
import {auditAccessibility} from './helpers/accessibility';

async function ownPos(page:Page,pool:Pool){
  const username=`exit_${randomUUID().replaceAll('-','').slice(0,12)}`,userId=await seedIdentity(pool,username,'demo_sales',{employee:true}),sku=`EXIT_${randomUUID().slice(0,8)}`;
  const client=await pool.connect();let productId:string;
  try{
    expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);await client.query('BEGIN');
    productId=String((await client.query(`INSERT INTO products(sku,name,product_kind,category_id,list_price,status)
      SELECT $1,'Phụ kiện kiểm tra giữ nháp POS','ACCESSORY',id,1200,'ACTIVE' FROM product_categories ORDER BY product_categories.id LIMIT 1 RETURNING id`,[sku])).rows[0].id);
    await client.query('INSERT INTO inventories(product_id,quantity_on_hand,average_unit_cost) VALUES($1,4,100)',[productId]);
    await client.query(`INSERT INTO stock_movements(product_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,actor_id)
      VALUES($1,'OPENING',4,100,'BROWSER_POS_EXIT_FIXTURE',$1,$2,$3)`,[productId,`pos-exit-opening:${randomUUID()}`,userId]);await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  expect((await page.request.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);
  const source=async()=>({
    stock:(await pool.query('SELECT quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost,version FROM inventories WHERE product_id=$1',[productId])).rows[0],
    movements:(await pool.query('SELECT id,movement_type,signed_qty,unit_cost FROM stock_movements WHERE product_id=$1 ORDER BY stock_movements.id',[productId])).rows,
    sales:(await pool.query('SELECT count(*)::int AS n FROM order_items WHERE product_id=$1',[productId])).rows[0].n,
    orders:(await pool.query('SELECT count(*)::int AS n FROM orders o JOIN employees e ON e.id=o.handled_by WHERE e.user_id=$1',[userId])).rows[0].n,
    cash:(await pool.query('SELECT count(*)::int AS n FROM cash_transactions WHERE created_by=$1',[userId])).rows[0].n,
  });
  const drafts=async()=>(await pool.query('SELECT d.id,d.version,d.status,d.payload FROM pos_drafts d JOIN employees e ON e.id=d.employee_id WHERE e.user_id=$1 ORDER BY d.id',[userId])).rows;
  await page.goto('/management/pos',{waitUntil:'networkidle'});await expect(page.getByRole('heading',{name:'Bán hàng tại quầy (POS)',exact:true})).toBeVisible();
  await page.getByLabel('Chọn sản phẩm',{exact:true}).selectOption(productId!);await page.getByRole('button',{name:'Thêm dòng',exact:true}).click();
  return {username,userId,productId:productId!,source,drafts,account:page.getByRole('banner').getByRole('link',{name:'Tài khoản của tôi',exact:true})};
}

test('UC02/BR30 saves a new unsaved POS draft before account navigation and real global logout; login restores it without stock/cash',async({page,browser})=>{
  test.setTimeout(120_000);const pool=await poolFor(page),watch=monitor(page),sibling=await browser.newContext({baseURL:process.env.ECOBIKE_E2E_BASE_URL});
  try{
    const f=await ownPos(page,pool),before=await f.source(),note='Nội dung nháp trước khi đăng xuất';
    expect((await sibling.request.post('/api/auth/login',{data:{identifier:f.username,password:'Demo@1234'}})).status()).toBe(200);
    await page.getByLabel('Ghi chú đơn nháp').fill(note);expect(await page.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;})).toBe(true);
    await f.account.click();const dialog=page.getByRole('dialog',{name:'Kiểm tra nháp trước khi rời quầy',exact:true});await expect(dialog).toBeVisible();await expect(page).toHaveURL(/\/management\/pos$/);expect(await f.drafts()).toHaveLength(0);
    for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);
      const box=await dialog.boundingBox();expect(Boolean(box&&box.x>=8&&box.y>=8&&box.x+box.width<=width-8&&box.y+box.height<=892)).toBe(true);expect(Math.abs(box!.x+box!.width/2-width/2)).toBeLessThanOrEqual(2);expect(Math.abs(box!.y+box!.height/2-450)).toBeLessThanOrEqual(2);
      await page.screenshot({path:`../test-results/pos-draft-exit-dialog-${width}.png`});
    }
    await expect(dialog.getByRole('button',{name:'Ở lại quầy',exact:true})).toBeFocused();await page.keyboard.press('Tab');await expect(dialog.getByRole('button',{name:'Lưu nháp và tiếp tục',exact:true})).toBeFocused();await page.keyboard.press('Shift+Tab');await expect(dialog.getByRole('button',{name:'Ở lại quầy',exact:true})).toBeFocused();await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(page.getByLabel('Ghi chú đơn nháp')).toHaveValue(note);
    await f.account.click();const saved=page.waitForResponse(r=>r.url().endsWith('/api/pos/drafts')&&r.request().method()==='POST');await dialog.getByRole('button',{name:'Lưu nháp và tiếp tục',exact:true}).click();expect((await saved).status()).toBe(201);await expect(page).toHaveURL(/\/account$/);
    const drafts=await f.drafts();expect(drafts).toHaveLength(1);expect(drafts[0]).toMatchObject({version:1,status:'OPEN',payload:{note}});expect(await f.source()).toEqual(before);
    // Let the staff capability read finish before intentionally revoking all
    // sessions; the draft/logout journey is not a race against an unrelated GET.
    await expect(page.getByRole('link',{name:'Vào khu vực làm việc',exact:true})).toBeVisible();await page.waitForLoadState('networkidle');
    await page.getByRole('button',{name:'Đăng xuất trên tất cả thiết bị',exact:true}).click();await page.getByRole('button',{name:'Xác nhận đăng xuất toàn bộ thiết bị',exact:true}).click();await expect(page).toHaveURL(/\/login$/);await page.waitForLoadState('networkidle');
    expect((await sibling.request.get('/api/auth/me')).status()).toBe(401);expect(await f.drafts()).toEqual(drafts);
    expect((await page.request.post('/api/auth/login',{data:{identifier:f.username,password:'Demo@1234'}})).status()).toBe(200);await page.goto('/management/pos',{waitUntil:'networkidle'});await page.getByRole('button',{name:`Mở nháp #${drafts[0].id}`,exact:true}).click();await expect(page.getByLabel('Ghi chú đơn nháp')).toHaveValue(note);
    await f.account.click();await expect(page).toHaveURL(/\/account$/);await expect(dialog).toHaveCount(0);expect(await f.source()).toEqual(before);await page.waitForLoadState('networkidle');expect(watch.errors).toEqual([]);
  }finally{await sibling.close();await pool.end();}
});

test('POS failed new-draft save never logs out or leaves; explicit discard does not create or delete source',async({page})=>{
  const pool=await poolFor(page),watch=monitor(page);try{
    const f=await ownPos(page,pool),before=await f.source();await page.getByLabel('Ghi chú đơn nháp').fill('Giữ lại nội dung chưa được lưu');await f.account.click();
    const dialog=page.getByRole('dialog',{name:'Kiểm tra nháp trước khi rời quầy',exact:true});const pattern='**/api/pos/drafts';
    await page.route(pattern,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Dịch vụ lưu nháp tạm thời không khả dụng.'})}));
    await watch.step(503,'POST',/\/api\/pos\/drafts$/,async()=>{await dialog.getByRole('button',{name:'Lưu nháp và tiếp tục',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('Chưa xác nhận được nháp đã lưu');await page.waitForLoadState('networkidle');});
    await expect(page).toHaveURL(/\/management\/pos$/);expect(await f.drafts()).toHaveLength(0);expect((await page.request.get('/api/auth/me')).status()).toBe(200);
    await page.unroute(pattern);await dialog.getByRole('button',{name:'Bỏ phần chưa lưu',exact:true}).click();await expect(page).toHaveURL(/\/account$/);expect(await f.drafts()).toHaveLength(0);expect(await f.source()).toEqual(before);await page.waitForLoadState('networkidle');expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});

test('POS existing-draft commit with lost response keeps navigation blocked; original-key retry preserves one update',async({page})=>{
  test.setTimeout(90_000);const pool=await poolFor(page),watch=monitor(page);try{
    const f=await ownPos(page,pool),before=await f.source();await page.getByLabel('Ghi chú đơn nháp').fill('Nội dung đã lưu ban đầu');await page.getByRole('button',{name:'Lưu đơn nháp',exact:true}).click();await expect(page.getByText(/Đã lưu đơn nháp #/)).toBeVisible();
    const original=(await f.drafts())[0],note='Nội dung sửa cần lưu trước khi rời';await page.getByLabel('Ghi chú đơn nháp').fill(note);await f.account.click();
    const dialog=page.getByRole('dialog',{name:'Kiểm tra nháp trước khi rời quầy',exact:true}),path=`/api/pos/drafts/${original.id}`,pattern=`**${path}`;
    let release!:()=>void,committed!:()=>void,failed!:(e:unknown)=>void,count=0;const keys:string[]=[];
    const gate=new Promise<void>(r=>{release=r;}),done=new Promise<void>((resolve,reject)=>{committed=resolve;failed=reject;});
    page.on('request',r=>{if(r.method()==='PATCH'&&r.url().endsWith(path)){count++;keys.push(r.headers()['idempotency-key']??'');}});
    await page.route(pattern,async route=>{try{expect((await route.fetch({maxRetries:0,maxRedirects:0})).status()).toBe(200);committed();await gate;}catch(e){failed(e);}finally{await route.abort('failed');}});
    await watch.step('abort','PATCH',new RegExp(`${path}$`),async()=>{
      try{await dialog.getByRole('button',{name:'Lưu nháp và tiếp tục',exact:true}).click();await done;await expect(dialog.getByRole('button',{name:'Bỏ phần chưa lưu',exact:true})).toBeDisabled();}finally{release();}
      await expect(dialog.getByRole('alert')).toContainText('Chưa xác nhận được nháp đã lưu');await page.waitForLoadState('networkidle');
    });await page.unroute(pattern);expect(count).toBe(1);await expect(page).toHaveURL(/\/management\/pos$/);expect((await page.request.get('/api/auth/me')).status()).toBe(200);
    const committedRows=await f.drafts();expect(committedRows).toHaveLength(1);expect(committedRows[0]).toMatchObject({version:2,payload:{note}});
    await dialog.getByRole('button',{name:'Lưu nháp và tiếp tục',exact:true}).click();await expect(page).toHaveURL(/\/account$/);expect(count).toBe(2);expect(Boolean(keys[0])&&keys[0]===keys[1]).toBe(true);expect(await f.drafts()).toEqual(committedRows);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1 AND action='POS_DRAFT_OPERATION' AND entity_id=$2 AND after_json->>'kind'='UPDATE'",[f.userId,original.id])).rows[0].n).toBe(1);expect(await f.source()).toEqual(before);await page.waitForLoadState('networkidle');expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});

test('POS resetting and reopening a draft protects typed edits on the same route',async({page})=>{
  const pool=await poolFor(page),watch=monitor(page);try{
    const f=await ownPos(page,pool),before=await f.source(),dialog=page.getByRole('dialog',{name:'Kiểm tra nháp trước khi rời quầy',exact:true});
    await page.getByLabel('Ghi chú đơn nháp').fill('Nội dung mới chưa lưu');await page.getByRole('button',{name:'Tạo đơn nháp mới',exact:true}).click();await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'Ở lại quầy',exact:true}).click();await expect(page.getByLabel('Ghi chú đơn nháp')).toHaveValue('Nội dung mới chưa lưu');
    await page.getByRole('button',{name:'Tạo đơn nháp mới',exact:true}).click();await dialog.getByRole('button',{name:'Bỏ phần chưa lưu',exact:true}).click();await expect(page.getByLabel('Ghi chú đơn nháp')).toHaveValue('');expect(await f.drafts()).toHaveLength(0);
    await page.getByLabel('Ghi chú đơn nháp').fill('Nháp cần giữ khi chuyển');await page.getByRole('button',{name:'Lưu đơn nháp',exact:true}).click();await expect(page.getByText(/Đã lưu đơn nháp #/)).toBeVisible();const draft=(await f.drafts())[0];
    await page.getByLabel('Ghi chú đơn nháp').fill('Chỉnh sửa cần giữ trước khi mở lại');await page.getByRole('button',{name:`Mở nháp #${draft.id}`,exact:true}).click();await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'Ở lại quầy',exact:true}).click();await expect(page.getByLabel('Ghi chú đơn nháp')).toHaveValue('Chỉnh sửa cần giữ trước khi mở lại');
    await page.getByRole('button',{name:`Mở nháp #${draft.id}`,exact:true}).click();await dialog.getByRole('button',{name:'Lưu nháp và tiếp tục',exact:true}).click();await expect(dialog).not.toBeVisible();await expect(page.getByLabel('Ghi chú đơn nháp')).toHaveValue('Chỉnh sửa cần giữ trước khi mở lại');
    const after=await f.drafts();expect(after).toHaveLength(1);expect(after[0]).toMatchObject({id:draft.id,version:2,payload:{note:'Chỉnh sửa cần giữ trước khi mở lại'}});expect(await f.source()).toEqual(before);await page.waitForLoadState('networkidle');expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});
