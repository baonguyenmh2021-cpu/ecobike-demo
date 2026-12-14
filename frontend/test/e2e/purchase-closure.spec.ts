import {expect,test,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {monitor,poolFor,seedIdentity} from './helpers/account-acceptance';
import {auditAccessibility} from './helpers/accessibility';
import type {Pool} from 'pg';
async function fixture(page:Page,pool:Pool){
 const suffix=randomUUID().slice(0,8),warehouse=`pcwh_${suffix}`,accountant=`pcac_${suffix}`;
 await seedIdentity(pool,warehouse,'demo_warehouse',{employee:true});await seedIdentity(pool,accountant,'demo_accountant',{employee:true});
 const login=async(name:string)=>{expect((await page.request.post('/api/auth/login',{data:{identifier:name,password:'Demo@1234'}})).status()).toBe(200);return(await(await page.request.get('/api/auth/me')).json()).csrfToken as string;};
 const csrf=await login(warehouse),actor=(await(await page.request.get('/api/auth/me')).json()).user.id;
 expect((await pool.query('SELECT current_database() name')).rows[0].name).toBe(process.env.DB_NAME);
 const supplier=(await pool.query("INSERT INTO suppliers(code,name,status) VALUES($1,'Nhà cung cấp kiểm thử đóng PO','ACTIVE') RETURNING id",[`PC-${suffix}`])).rows[0].id;
 const category=(await pool.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
 const product=(await pool.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES($1,'Phụ kiện kiểm thử đóng PO','ACCESSORY',$2,500,'ACTIVE') RETURNING id",[`PCSKU-${suffix}`,category])).rows[0].id;
 const po=(await pool.query("INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount,approved_at) VALUES($1,$2,$3,'SENT',400,now()) RETURNING id,code,version,approved_at",[`PCPO-${suffix}`,supplier,actor])).rows[0];
 const line=(await pool.query('INSERT INTO purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_cost) VALUES($1,$2,2,200) RETURNING id',[po.id,product])).rows[0].id;
 const received=await page.request.post('/api/goods-receipts',{headers:{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},data:{purchaseOrderId:po.id,expectedVersion:po.version,lines:[{purchaseOrderItemId:line,received:2,accepted:2,rejected:0,pending:0,note:'Isolated accepted receiving source for financial closure.',vehicles:[]}]}});expect(received.status()).toBe(201);const receipt=await received.json();
 const settle=async()=>{const csrf=await login(accountant),ctx=await(await page.request.get(`/api/goods-receipts/${receipt.id}/supplier-debt`)).json();const debt=await page.request.post(`/api/goods-receipts/${receipt.id}/supplier-debt`,{headers:{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},data:{expectedSnapshot:ctx.snapshot,expectedDebtTotal:null,reference:`INV-${suffix}`,evidenceUrl:'https://evidence.example.test/invoice',dueAt:null,reason:'Isolated accountant accepted-only document confirmation.'}});expect(debt.status()).toBe(201);const d=await debt.json();expect((await page.request.post(`/api/debts/${d.debtId}/payments`,{headers:{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},data:{amount:d.totalAmount,cashAccount:'BANK'}})).status()).toBe(201);};
 return{po,product,receipt,warehouse,accountant,login,settle,path:`/management/purchase-closures?purchaseOrderId=${po.id}`};
}
test('UC31/40 real receipt/debt/payment -> Accountant confirmation -> Warehouse closure retains history and recovers committed response loss',async({page})=>{
 test.setTimeout(180000);const pool=await poolFor(page),watch=monitor(page);
 try{const f=await fixture(page,pool);await f.settle();await page.goto(f.path,{waitUntil:'networkidle'});await expect(page.getByRole('heading',{name:f.po.code,exact:true})).toBeVisible();
  await page.getByLabel('Mã chứng từ đối soát').fill('ACCOUNTANT-CLOSE-001');await page.getByLabel('URL bằng chứng HTTPS').fill('https://evidence.example.test/closing');await page.getByLabel('Lý do xác nhận').fill('Kế toán xác nhận công nợ đã đối soát và thanh toán đủ.');
  const confirmation=page.waitForResponse(r=>r.url().endsWith('/confirm')&&r.request().method()==='POST');await page.getByRole('button',{name:'Xác nhận công nợ đã đối soát và thanh toán đủ'}).click();expect((await confirmation).status()).toBe(201);await expect(page.getByText('Xác nhận còn khớp nguồn hiện tại.')).toBeVisible();await page.waitForLoadState('networkidle');
  for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});await auditAccessibility(page,width);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.screenshot({path:`../test-results/purchase-closure-confirmed-${width}.png`,fullPage:true});}
  const stock=(await pool.query('SELECT * FROM inventories WHERE product_id=$1',[f.product])).rows[0],before=(await pool.query('SELECT * FROM purchase_orders WHERE id=$1',[f.po.id])).rows[0];
  await f.login(f.warehouse);await page.reload({waitUntil:'networkidle'});await page.getByLabel('Lý do xác nhận').fill('Kho đóng PO sau đối soát nhận hàng, QC và công nợ.');await page.getByLabel('Lý do xác nhận').focus();await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Đóng PO đã đối soát'})).toBeFocused();
  let original:{body:string;key:string}|null=null;const target=`**/api/purchase-closures/${f.po.id}/close`;
  await page.route(target,async route=>{original={body:route.request().postData()!,key:route.request().headers()['idempotency-key']};expect((await route.fetch()).status()).toBe(201);await route.abort('failed');},{times:1});
  await watch.step('abort','POST',new RegExp(`/purchase-closures/${f.po.id}/close$`),async()=>{await page.getByRole('button',{name:'Đóng PO đã đối soát'}).click();await expect(page.getByRole('heading',{name:'Thao tác chưa rõ kết quả'})).toBeVisible();});
  await page.setViewportSize({width:390,height:1000});await auditAccessibility(page,390);await page.screenshot({path:'../test-results/purchase-closure-uncertain-390.png',fullPage:true});
  await page.getByRole('button',{name:'Tải lại đối soát'}).click();await expect(page.getByText(/Đã đóng lúc/)).toBeVisible();
  const retry=page.waitForResponse(r=>r.url().endsWith('/close')&&r.request().method()==='POST');await page.getByRole('button',{name:'Thử lại đúng thao tác'}).click();const response=await retry;expect(response.status()).toBe(201);expect(response.request().postData()).toBe(original!.body);expect(response.request().headers()['idempotency-key']).toBe(original!.key);
  await expect(page.getByText(/Đã đóng PO\. Lịch sử/)).toBeVisible();await page.waitForLoadState('networkidle');
  const after=(await pool.query('SELECT * FROM purchase_orders WHERE id=$1',[f.po.id])).rows[0];expect(after.status).toBe('CLOSED');expect({...after,status:before.status,version:before.version}).toEqual(before);expect(after.version).toBe(before.version+1);expect((await pool.query('SELECT * FROM inventories WHERE product_id=$1',[f.product])).rows[0]).toEqual(stock);
  expect(Number((await pool.query("SELECT count(*) n FROM audit_logs WHERE action='PURCHASE_CLOSED' AND entity_id=$1",[f.po.id])).rows[0].n)).toBe(1);
  await page.setViewportSize({width:1440,height:1000});await auditAccessibility(page,1440);await page.screenshot({path:'../test-results/purchase-closure-complete-1440.png',fullPage:true});await page.getByRole('link',{name:'Danh sách PO nhận đủ'}).click();await expect(page.getByRole('link',{name:new RegExp(f.po.code)})).toBeVisible();expect(watch.errors).toEqual([]);
 }finally{await pool.end();}
});
test('UC31/40 incomplete financial source stays blocked in real UI and has no closure effects',async({page})=>{
 const pool=await poolFor(page),watch=monitor(page);try{const f=await fixture(page,pool);await f.login(f.accountant);await page.goto(f.path,{waitUntil:'networkidle'});await expect(page.getByText('Công nợ chưa ghi nhận đủ hoặc chưa thanh toán đủ.')).toBeVisible();await expect(page.getByRole('button',{name:'Xác nhận công nợ đã đối soát và thanh toán đủ'})).toBeDisabled();expect((await pool.query('SELECT status FROM purchase_orders WHERE id=$1',[f.po.id])).rows[0].status).toBe('RECEIVED');await page.setViewportSize({width:390,height:1000});await auditAccessibility(page,390);await page.screenshot({path:'../test-results/purchase-closure-blocked-390.png',fullPage:true});expect(watch.errors).toEqual([]);}finally{await pool.end();}
});
