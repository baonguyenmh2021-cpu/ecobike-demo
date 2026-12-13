import {expect,test,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {monitor,poolFor,seedIdentity} from './helpers/account-acceptance';
import {auditAccessibility} from './helpers/accessibility';
import type {Pool} from 'pg';
async function fixture(page:Page,pool:Pool,vehicle:boolean){
  const suffix=randomUUID().slice(0,8),warehouse=`rdwh_${suffix}`,owner=`rdow_${suffix}`;
  await seedIdentity(pool,warehouse,'demo_warehouse',{employee:true});await seedIdentity(pool,owner,'demo_owner',{employee:true});
  const login=async(username:string)=>{expect((await page.request.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);return (await(await page.request.get('/api/auth/me')).json()).csrfToken as string;};
  const csrf=await login(warehouse),actor=(await(await page.request.get('/api/auth/me')).json()).user.id;
  const client=await pool.connect();let product,po,line;
  try{expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);await client.query('BEGIN');
    const supplier=(await client.query("INSERT INTO suppliers(code,name,status) VALUES($1,'Isolated rejected receipt source','ACTIVE') RETURNING id",[`RD-${suffix}`])).rows[0].id;
    const category=(await client.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
    product=(await client.query("INSERT INTO products(sku,name,product_kind,category_id,vehicle_type_id,list_price,status) VALUES($1,'Hàng kiểm thử QC bị loại',$2::text,$3,CASE WHEN $2::text='VEHICLE' THEN (SELECT id FROM vehicle_types ORDER BY id LIMIT 1) ELSE NULL END,200,'ACTIVE') RETURNING id",[`RDSKU-${suffix}`,vehicle?'VEHICLE':'ACCESSORY',category])).rows[0].id;
    po=(await client.query("INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount,approved_at) VALUES($1,$2,$3,'SENT',500,now()) RETURNING id,version",[`RDPO-${suffix}`,supplier,actor])).rows[0];
    line=(await client.query('INSERT INTO purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_cost) VALUES($1,$2,5,100) RETURNING id',[po.id,product])).rows[0].id;await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  const vehicles=vehicle?Array.from({length:5},(_,i)=>({frameNumber:`RDUI-${suffix}-${i}`,quality:i===0?'ACCEPTED':i===4?'PENDING':'REJECTED'})):[];
  const response=await page.request.post('/api/goods-receipts',{headers:{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},data:{purchaseOrderId:po.id,expectedVersion:po.version,lines:[{purchaseOrderItemId:line,received:5,accepted:1,rejected:3,pending:1,note:'Isolated receiving rejection QC evidence.',vehicles}]}});expect(response.status()).toBe(201);const receipt=await response.json(),item=(await(await page.request.get(`/api/goods-receipts/${receipt.id}`)).json()).items[0];
  return {warehouse,owner,product,receipt:receipt.id,item:item.id,login,path:`/management/receipt-dispositions?receiptId=${receipt.id}&itemId=${item.id}`};
}
for(const vehicle of [false,true])test(`UC27 real ${vehicle?'serial supplier return':'accessory disposal'} proposal/Owner decision/execution preserves QC and retries once`,async({page})=>{
  test.setTimeout(180_000);const pool=await poolFor(page),watch=monitor(page);
  try{
    const f=await fixture(page,pool,vehicle),read=async()=>({stock:(await pool.query('SELECT * FROM inventories WHERE product_id=$1',[f.product])).rows[0],qc:(await pool.query('SELECT * FROM goods_receipt_items WHERE id=$1',[f.item])).rows[0]});const before=await read();
    await page.goto(f.path,{waitUntil:'networkidle'});await expect(page.getByText('Còn 3 đơn vị bị loại chưa xuất xử lý.')).toBeVisible();await page.getByLabel('Hướng xử lý').selectOption(vehicle?'SUPPLIER_RETURN':'DISPOSAL');await page.getByLabel('Số lượng đề nghị').fill('2');
    if(vehicle){const boxes=page.getByRole('checkbox');await boxes.nth(0).check();await boxes.nth(1).check();}
    await page.getByLabel('Lý do đề nghị',{exact:true}).fill('Kho xác minh hàng bị loại và đề nghị xử lý.');
    const proposed=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/proposals'));await page.getByRole('button',{name:'Trình Owner xử lý hàng bị loại'}).click();const p=await(await proposed).json();await page.waitForLoadState('networkidle');expect(await read()).toEqual(before);
    await f.login(f.owner);await page.goto('/management/receipt-dispositions',{waitUntil:'networkidle'});await page.getByRole('link',{name:`Mở đề nghị #${p.id}`,exact:true}).click();await expect(page.getByText('Nguồn đã trình:',{exact:false})).toBeVisible();if(vehicle){const frames=page.getByRole('list',{name:`Số khung đã trình trong đề nghị ${p.id}`});await expect(frames.locator('li')).toHaveCount(2);}await page.getByLabel('Lý do quyết định / ghi nhận thực hiện').fill('Owner đối chiếu và duyệt độc lập.');await page.getByRole('button',{name:`Duyệt đề nghị #${p.id}`,exact:true}).click();await expect(page.getByText(`Đã duyệt, chưa thực hiện · Người đề nghị`,{exact:false})).toBeVisible();expect(await read()).toEqual(before);
    await f.login(f.warehouse);await page.goto(f.path,{waitUntil:'networkidle'});await page.getByLabel('Lý do quyết định / ghi nhận thực hiện').fill('Kiểm thử chứng từ thực hiện, không xác nhận giao dịch ngoài đời.');await page.getByLabel('Mã chứng từ thực hiện').fill('RD-UI-DOCUMENT');await page.getByLabel('URL bằng chứng thực hiện (HTTPS)').fill('https://evidence.example.test/rejected-stock');
    const path=`**/api/receipt-dispositions/${f.receipt}/proposals/${p.id}/execute`;
    if(!vehicle){await page.route(path,async route=>{expect((await route.fetch({maxRetries:0,maxRedirects:0})).status()).toBe(201);await route.abort('failed');});await watch.step('abort','POST',/\/receipt-dispositions\/\d+\/proposals\/\d+\/execute$/,async()=>{await page.getByRole('button',{name:`Ghi nhận đã thực hiện #${p.id}`}).click();await expect(page.getByRole('alert')).toBeVisible();await page.waitForLoadState('networkidle');});await page.unroute(path);
      for(const width of [390,1440]){await page.setViewportSize({width,height:1000});await auditAccessibility(page,width);await page.screenshot({path:`../test-results/receipt-disposition-uncertain-${width}.png`,fullPage:true});}
      await page.getByRole('button',{name:'Thử lại thao tác đã gửi'}).click();}
    else await page.getByRole('button',{name:`Ghi nhận đã thực hiện #${p.id}`}).click();
    await expect(page.getByText('Còn 1 đơn vị bị loại chưa xuất xử lý.')).toBeVisible();await expect(page.getByText('Đã thực hiện · Người đề nghị',{exact:false})).toBeVisible();await page.waitForLoadState('networkidle');
    const after=await read();expect(after.qc).toEqual(before.qc);expect(after.stock.quantity_on_hand).toBe(3);expect(after.stock.quarantine_quantity).toBe(2);expect(after.stock.average_unit_cost).toBe(before.stock.average_unit_cost);expect(after.stock.reserved_quantity).toBe(before.stock.reserved_quantity);
    expect((await pool.query("SELECT count(*)::int n FROM audit_logs WHERE action='RECEIPT_DISPOSITION_EXECUTED' AND entity_id=$1",[p.id])).rows[0].n).toBe(1);
    if(vehicle)expect((await pool.query("SELECT count(*)::int n FROM vehicle_units WHERE goods_receipt_item_id=$1 AND status='SUPPLIER_RETURNED'",[f.item])).rows[0].n).toBe(2);
    for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);if([390,1440].includes(width))await page.screenshot({path:`../test-results/receipt-disposition-${vehicle?'vehicle':'accessory'}-${width}.png`,fullPage:true});}
    expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});

test('UC27 independent Owner stops a stale unexecuted approval, preserving original header/QC/stock, and Warehouse can submit fresh source',async({page})=>{
  test.setTimeout(120_000);const pool=await poolFor(page),watch=monitor(page);
  try{
    const f=await fixture(page,pool,false),access=await(await page.request.get(`/api/receipt-dispositions/${f.receipt}/items/${f.item}`)).json();
    let csrf=await f.login(f.warehouse);const r=await page.request.post(`/api/receipt-dispositions/${f.receipt}/proposals`,{headers:{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},data:{itemId:f.item,expectedSnapshot:access.snapshot,kind:'DISPOSAL',quantity:1,unitIds:[],reason:'Original frozen warehouse proposal.'}});expect(r.status()).toBe(201);const p=await r.json();
    csrf=await f.login(f.owner);expect((await page.request.post(`/api/receipt-dispositions/${f.receipt}/proposals/${p.id}/decision`,{headers:{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},data:{expectedVersion:1,decision:'APPROVED',reason:'Original independent Owner approval.'}})).status()).toBe(201);
    expect((await pool.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);await pool.query('UPDATE inventories SET version=version+1 WHERE product_id=$1',[f.product]);
    const before=(await pool.query('SELECT * FROM approval_requests WHERE id=$1',[p.id])).rows[0],stock=(await pool.query('SELECT * FROM inventories WHERE product_id=$1',[f.product])).rows[0];
    await page.goto(f.path,{waitUntil:'networkidle'});await page.getByLabel('Lý do quyết định / ghi nhận thực hiện').fill('Owner dừng đề nghị chưa thực hiện để lập lại theo nguồn mới.');await page.getByRole('button',{name:`Dừng đề nghị #${p.id}`}).click();await expect(page.getByText('Đã dừng đề nghị · Người đề nghị',{exact:false})).toBeVisible();await page.waitForLoadState('networkidle');
    expect((await pool.query('SELECT * FROM approval_requests WHERE id=$1',[p.id])).rows[0]).toEqual(before);expect((await pool.query('SELECT * FROM inventories WHERE product_id=$1',[f.product])).rows[0]).toEqual(stock);
    await f.login(f.warehouse);await page.goto(f.path,{waitUntil:'networkidle'});await expect(page.getByRole('button',{name:`Ghi nhận đã thực hiện #${p.id}`})).toHaveCount(0);await page.getByLabel('Lý do đề nghị',{exact:true}).fill('Kho lập đề nghị mới sau quyết định dừng độc lập.');await page.getByRole('button',{name:'Trình Owner xử lý hàng bị loại'}).click();await expect(page.getByText('Chờ Owner duyệt · Người đề nghị',{exact:false})).toBeVisible();await page.waitForLoadState('networkidle');expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});
