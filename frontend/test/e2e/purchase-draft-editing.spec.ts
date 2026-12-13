import {expect,test} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {monitor,poolFor,seedIdentity} from './helpers/account-acceptance';
import {auditAccessibility} from './helpers/accessibility';

test('UC31 edits supplier and draft lines with exact money; lost response reload retains one immutable edit and replay',async({page})=>{
  test.setTimeout(120_000);
  const pool=await poolFor(page),watch=monitor(page);
  try{
    const username=`ed_${randomUUID().replaceAll('-','').slice(0,12)}`;
    await seedIdentity(pool,username,'demo_warehouse',{employee:true});
    expect((await page.request.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);
    const me=await(await page.request.get('/api/auth/me')).json();
    const optionResponse=await page.request.get('/api/purchase-orders/options');expect(optionResponse.status()).toBe(200);const options=await optionResponse.json();
    expect(options.products.length).toBeGreaterThanOrEqual(2);expect(options.suppliers.length).toBeGreaterThanOrEqual(2);
    const [first,second]=options.products,[supplier,replacement]=options.suppliers;
    const created=await page.request.post('/api/purchase-orders',{headers:{'X-CSRF-Token':me.csrfToken,'Idempotency-Key':randomUUID()},data:{supplierId:supplier.id,lines:[{productId:first.id,quantity:2,unitCost:'100.25'}]}});
    expect(created.status()).toBe(201);const {id}=await created.json();
    const snapshot=async()=>({
      po:(await pool.query('SELECT supplier_id,status,version,total_amount,approved_at,created_by FROM purchase_orders WHERE id=$1',[id])).rows[0],
      lines:(await pool.query('SELECT id,product_id,quantity_ordered,quantity_received,unit_cost FROM purchase_order_items WHERE purchase_order_id=$1 ORDER BY purchase_order_items.id',[id])).rows,
      stock:(await pool.query('SELECT product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost,version FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY inventories.product_id',[[first.id,second.id]])).rows,
      edits:(await pool.query("SELECT before_json,after_json FROM audit_logs WHERE action='PURCHASE_DRAFT_EDIT' AND after_json->>'id'=$1 ORDER BY audit_logs.id",[id])).rows,
      approvals:(await pool.query("SELECT count(*)::int AS n FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1",[id])).rows[0].n,
    });
    const before=await snapshot();await page.goto(`/management/purchase-orders/${id}`,{waitUntil:'networkidle'});await page.getByRole('link',{name:'Sửa bản nháp',exact:true}).click();
    await expect(page.getByLabel(`Đơn giá ${first.sku}`,{exact:true})).toHaveValue('100.25');
    await page.getByLabel('Nhà cung cấp',{exact:true}).selectOption(replacement.id);
    await page.getByRole('button',{name:`Xóa dòng ${first.sku}`,exact:true}).click();
    await page.getByLabel('Sản phẩm',{exact:true}).selectOption(second.id);await page.getByRole('button',{name:'Thêm dòng hàng',exact:true}).click();
    await page.getByLabel(`Số lượng ${second.sku}`,{exact:true}).fill('3');await page.getByLabel(`Đơn giá ${second.sku}`,{exact:true}).fill('123.45');
    const reason='Đã đối soát lại nhà cung cấp và nhu cầu nhập';await page.getByLabel('Lý do sửa đơn nháp',{exact:true}).fill(reason);await expect(page.getByText('370,35 ₫',{exact:true})).toBeVisible();
    for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);
      await page.screenshot({path:`../test-results/purchase-draft-edit-form-${width}.png`,fullPage:true});
    }
    let count=0,key='',release!:()=>void,committed!:()=>void,failed!:(cause:unknown)=>void;
    const gate=new Promise<void>(r=>{release=r;}),done=new Promise<void>((resolve,reject)=>{committed=resolve;failed=reject;});
    const path=`/api/purchase-orders/${id}/draft`,pattern=`**${path}`;
    page.on('request',r=>{if(r.method()==='PATCH'&&r.url().endsWith(path)){count++;key=r.headers()['idempotency-key']??'';}});
    await page.route(pattern,async route=>{try{expect((await route.fetch({maxRetries:0,maxRedirects:0})).status()).toBe(200);committed();await gate;}catch(e){failed(e);}finally{await route.abort('failed');}});
    const save=page.getByRole('button',{name:'Lưu thay đổi bản nháp',exact:true});
    await watch.step('abort','PATCH',new RegExp(`${path}$`),async()=>{
      try{await save.focus();await page.keyboard.press('Enter');await done;await save.evaluate(button=>button.closest('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));}finally{release();}
      await expect(page.getByRole('alert')).toContainText('Chưa nhận được kết quả lưu.');await page.waitForLoadState('networkidle');
    });await page.unroute(pattern);expect(count).toBe(1);expect(Boolean(key)).toBe(true);await expect(save).toBeDisabled();await expect(page.getByLabel('Lý do sửa đơn nháp')).toHaveValue(reason);
    const after=await snapshot();expect(after.po).toEqual({...before.po,supplier_id:replacement.id,total_amount:'370.35',version:2});expect(after.stock).toEqual(before.stock);expect(after.approvals).toBe(0);expect(after.lines).toHaveLength(1);
    expect(after.lines[0]).toMatchObject({product_id:second.id,quantity_ordered:3,quantity_received:0,unit_cost:'123.45'});expect(after.edits).toHaveLength(1);expect(after.edits[0].before_json.lines).toEqual(before.lines);expect(after.edits[0].after_json.reason).toBe(reason);
    await page.getByRole('button',{name:'Tải lại đơn',exact:true}).click();await expect(page.getByLabel('Lý do sửa đơn nháp')).toHaveValue('');await expect(page.getByLabel(`Đơn giá ${second.sku}`,{exact:true})).toHaveValue('123.45');
    expect(count).toBe(1);await expect(page.getByLabel('Nhà cung cấp',{exact:true})).toHaveValue(replacement.id);
    const replay=await page.request.patch(path,{headers:{'X-CSRF-Token':me.csrfToken,'Idempotency-Key':key},data:{supplierId:replacement.id,expectedVersion:1,reason,lines:[{productId:second.id,quantity:3,unitCost:'123.45'}]}});expect(replay.status()).toBe(200);expect(await snapshot()).toEqual(after);
    await page.getByRole('link',{name:'Về chi tiết đơn nhập',exact:true}).click();await expect(page.locator('.purchase-order-summary').getByText('370,35 ₫',{exact:true})).toBeVisible();
    const canceled=await page.request.post(`/api/purchase-orders/${id}/cancel-draft`,{headers:{'X-CSRF-Token':me.csrfToken,'Idempotency-Key':randomUUID()},data:{expectedVersion:2,reason:'Đóng bản nháp sau khi kiểm tra sửa đổi'}});expect(canceled.status()).toBe(201);
    await page.goto(`/management/purchase-orders/${id}/edit`,{waitUntil:'networkidle'});await expect(page.getByRole('heading',{name:'Đơn không còn là bản nháp',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Lưu thay đổi bản nháp',exact:true})).toHaveCount(0);
    expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});
