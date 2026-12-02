import {expect,test,type Page,type APIRequestContext} from '@playwright/test';
import {Pool} from 'pg';import {randomUUID} from 'node:crypto';
const cents=(value:string)=>{const[w,f='']=value.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'));};
const money=(n:bigint)=>`${n/100n}.${(n%100n).toString().padStart(2,'0')}`;
async function login(page:Page,actor:string){expect((await page.request.post('/api/auth/login',{data:{identifier:`demo_${actor}`,password:'Demo@1234'}})).status()).toBe(200);}
async function setup(page:Page,request:APIRequestContext){
 const name=process.env.DB_NAME??'';if(!/^ecobike_test_codex_[a-z0-9_]+$/.test(name)||!['127.0.0.1','localhost'].includes(process.env.DB_HOST??''))throw Error('Isolated DB required');
 expect((await(await request.get('/api/health/database')).json()).database.database).toBe(name);
 const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
 expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
 expect((await request.post('/api/auth/login',{data:{identifier:'demo_owner',password:'Demo@1234'}})).status()).toBe(200);
 const original=await(await request.get('/api/purchase-budgets/current')).json(),period=original.period;
 const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
 const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,'Browser approvals supplier','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id;
 const product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Phụ kiện kiểm thử duyệt đơn nhập','ACCESSORY',$2,100,'ACTIVE') RETURNING id",[`BROWSER-APP-${randomUUID().slice(0,8)}`,category])).rows[0].id;
 const orders:string[]=[],errors:string[]=[],network:string[]=[],consoleErrors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));page.on('requestfailed',r=>network.push(r.url()));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});
 async function create(amount:string){await login(page,'warehouse');const session=await(await page.request.get('/api/auth/me')).json();
  const created=await page.request.post('/api/purchase-orders',{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data:{supplierId:supplier,lines:[{productId:product,quantity:1,unitCost:amount}]}});expect(created.status()).toBe(201);
  const po=await created.json();orders.push(po.id);const submitted=await page.request.post(`/api/purchase-orders/${po.id}/submit`,{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data:{expectedVersion:1}});expect(submitted.status()).toBe(201);return{...po,...await submitted.json()};
 }
 async function budgetUI(amount:string,expected=200){await login(page,'owner');await page.goto('/management/purchase-budgets');
  await expect(page.getByRole('heading',{name:`Cấu hình kỳ ${period}`,exact:true})).toBeVisible();
  await page.getByLabel('Ngân sách được cấp (₫)',{exact:true}).fill(amount);await page.getByLabel('Lý do cập nhật ngân sách',{exact:true}).fill('Approved browser test budget allocation for this month');
  const pending=page.waitForResponse(r=>r.url().endsWith(`/api/purchase-budgets/${period}`)&&r.request().method()==='PUT');await page.getByRole('button',{name:'Lưu ngân sách tháng',exact:true}).click();const response=await pending;expect(response.status()).toBe(expected);
  if(expected===200)await expect(page.getByRole('status')).toContainText('Đã cập nhật ngân sách và ghi audit.');else await expect(page.getByRole('alert')).toContainText('Không thể giảm ngân sách dưới số tiền đã cam kết.');
 }
 async function widths(prefix:string){for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);if(width===390||width===1440)await page.screenshot({path:`test-results/${prefix}-${width}.png`,fullPage:true});}}
 async function cancelUI(id:string){await login(page,'warehouse');await page.goto(`/management/purchase-orders/${id}`);await page.getByLabel('Lý do hủy đơn đã duyệt',{exact:true}).fill('Supplier has not been contacted; safe commitment release');
  const pending=page.waitForResponse(r=>r.url().endsWith(`/api/purchase-orders/${id}/cancel-approved`)&&r.request().method()==='POST');await page.getByRole('button',{name:'Hủy đơn và giải phóng ngân sách',exact:true}).click();expect((await pending).status()).toBe(201);await expect(page.getByText('Đã hủy',{exact:true})).toBeVisible();
 }
 async function close(){try{
  expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
  await login(page,'warehouse');const session=await(await page.request.get('/api/auth/me')).json();
  for(const id of orders){const po=(await db.query('SELECT status,version FROM purchase_orders WHERE id=$1',[id])).rows[0];if(po.status==='APPROVED')expect((await page.request.post(`/api/purchase-orders/${id}/cancel-approved`,{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data:{expectedVersion:po.version,reason:'Release verified browser fixture commitment'}})).status()).toBe(201);}
  const current=await(await request.get(`/api/purchase-budgets/${period}`)).json();if(original.allocated!==null&&cents(original.allocated)>=cents(current.used)){
   const owner=await(await request.get('/api/auth/me')).json();expect((await request.put(`/api/purchase-budgets/${period}`,{headers:{'x-csrf-token':owner.csrfToken,'idempotency-key':randomUUID()},data:{amount:original.allocated,expectedAmount:current.allocated,reason:'Restore pre-test explicit monthly budget'}})).status()).toBe(200);
  }
 }finally{await db.end();}}
 return{db,period,request,create,budgetUI,widths,cancelUI,close,errors,network,consoleErrors};
}

test('UC50 manager approves against monthly budget, owner cannot underfund commitments, warehouse releases safely',async({page,request})=>{
 test.setTimeout(90_000);const c=await setup(page,request);try{
  const po=await c.create('100.25'),initial=await(await request.get(`/api/purchase-budgets/${c.period}`)).json();
  await c.budgetUI(money(cents(initial.used)+30000000000n));await c.widths('purchase-budget');
  const before=await(await request.get(`/api/purchase-budgets/${c.period}`)).json();
  await login(page,'manager');await page.goto('/management/purchase-approvals');await page.getByRole('link',{name:po.code,exact:true}).click();
  await expect(page.getByRole('heading',{name:`Ngân sách nhập hàng · ${c.period}`,exact:true})).toBeVisible();
  await page.getByLabel('Quyết định',{exact:true}).selectOption('APPROVED');await page.getByLabel('Lý do quyết định',{exact:true}).fill('Within manager limit and approved monthly procurement budget');
  await page.getByLabel('Lý do quyết định',{exact:true}).focus();await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Ghi quyết định',exact:true})).toBeFocused();
  await c.widths('manager-purchase-approval');const pending=page.waitForResponse(r=>r.url().endsWith(`/api/purchase-approvals/${po.approvalId}/decision`)&&r.request().method()==='POST');await page.getByRole('button',{name:'Ghi quyết định',exact:true}).click();expect((await pending).status()).toBe(201);
  await expect(page.getByText('Đã duyệt',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Ghi quyết định',exact:true})).toHaveCount(0);
  const approved=await(await request.get(`/api/purchase-budgets/${c.period}`)).json();expect(cents(approved.used)-cents(before.used)).toBe(10025n);
  expect((await c.db.query('SELECT status FROM purchase_orders WHERE id=$1',[po.id])).rows[0].status).toBe('APPROVED');
  await c.budgetUI('0.00',409);expect((await(await request.get(`/api/purchase-budgets/${c.period}`)).json()).allocated).toBe(before.allocated);
  await c.cancelUI(po.id);expect((await(await request.get(`/api/purchase-budgets/${c.period}`)).json()).used).toBe(before.used);
  expect(c.errors).toEqual([]);expect(c.network).toEqual([]);expect(c.consoleErrors.filter(m=>!m.includes('status of 409'))).toEqual([]);
 }finally{await c.close();}
});

test('UC58 owner sees insufficient budget, can explicitly reject, then approves another PO after audited allocation',async({page,request})=>{
 test.setTimeout(90_000);const c=await setup(page,request);try{
  const rejected=await c.create('60000000.00'),approved=await c.create('60000000.00');
  const original=await(await request.get(`/api/purchase-budgets/${c.period}`)).json();await c.budgetUI(money(cents(original.used)+10000n));
  await page.goto(`/management/large-purchase-approvals/${rejected.approvalId}`);await page.getByLabel('Quyết định',{exact:true}).selectOption('APPROVED');await page.getByLabel('Lý do quyết định',{exact:true}).fill('Requires review against the remaining monthly budget');
  await expect(page.getByRole('button',{name:'Ghi quyết định',exact:true})).toBeDisabled();await expect(page.getByText('Đơn vượt ngân sách còn lại. Không thể phê duyệt.',{exact:true})).toBeVisible();
  await page.getByLabel('Quyết định',{exact:true}).selectOption('REJECTED');const rejectedResponse=page.waitForResponse(r=>r.url().endsWith(`/api/large-purchase-approvals/${rejected.approvalId}/decision`)&&r.request().method()==='POST');await page.getByRole('button',{name:'Ghi quyết định',exact:true}).click();expect((await rejectedResponse).status()).toBe(201);await expect(page.getByText('Đã từ chối',{exact:true})).toBeVisible();
  expect((await(await request.get(`/api/purchase-budgets/${c.period}`)).json()).used).toBe(original.used);
  await c.budgetUI(money(cents(original.used)+30000000000n));await page.goto('/management/large-purchase-approvals');await page.getByRole('link',{name:approved.code,exact:true}).click();
  await page.getByLabel('Quyết định',{exact:true}).selectOption('APPROVED');await page.getByLabel('Lý do quyết định',{exact:true}).fill('Owner reviewed quotation and the explicit funded monthly budget');
  await c.widths('owner-purchase-approval');const decision=page.waitForResponse(r=>r.url().endsWith(`/api/large-purchase-approvals/${approved.approvalId}/decision`)&&r.request().method()==='POST');await page.getByRole('button',{name:'Ghi quyết định',exact:true}).click();expect((await decision).status()).toBe(201);await expect(page.getByText('Đã duyệt',{exact:true})).toBeVisible();
  expect(cents((await(await request.get(`/api/purchase-budgets/${c.period}`)).json()).used)-cents(original.used)).toBe(6000000000n);
  await c.cancelUI(approved.id);expect((await(await request.get(`/api/purchase-budgets/${c.period}`)).json()).used).toBe(original.used);
  expect(c.errors).toEqual([]);expect(c.network).toEqual([]);expect(c.consoleErrors).toEqual([]);
 }finally{await c.close();}
});
