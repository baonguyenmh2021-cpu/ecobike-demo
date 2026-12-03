import {expect,test} from '@playwright/test';import {Pool} from 'pg';import {randomUUID} from 'node:crypto';
const cents=(value:string)=>{const[w,f='']=value.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'));};
const money=(n:bigint)=>`${n/100n}.${(n%100n).toString().padStart(2,'0')}`;

test('UC31 records manual supplier evidence, preserves committed budget and opens a real inbound UC32 shipment',async({page,request})=>{
 test.setTimeout(90_000);
 const name=process.env.DB_NAME??'';if(!/^ecobike_test_codex_[a-z0-9_]+$/.test(name)||!['127.0.0.1','localhost'].includes(process.env.DB_HOST??''))throw Error('Isolated DB required');
 expect((await(await request.get('/api/health/database')).json()).database.database).toBe(name);
 const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
 let original:{period:string;allocated:string|null;used:string}|undefined;
 const errors:string[]=[],network:string[]=[],consoleErrors:string[]=[],httpErrors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));page.on('requestfailed',r=>network.push(r.url()));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text());});page.on('response',r=>{if(r.status()>=400&&!(r.status()===400&&r.url().endsWith('/supplier-send')))httpErrors.push(`${r.status()} ${r.url()}`);});
 async function login(actor:string){expect((await page.request.post('/api/auth/login',{data:{identifier:`demo_${actor}`,password:'Demo@1234'}})).status()).toBe(200);return(await page.request.get('/api/auth/me')).json();}
 try{
  expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
  expect((await request.post('/api/auth/login',{data:{identifier:'demo_owner',password:'Demo@1234'}})).status()).toBe(200);
  const owner=await(await request.get('/api/auth/me')).json();original=await(await request.get('/api/purchase-budgets/current')).json();
  expect((await request.put(`/api/purchase-budgets/${original!.period}`,{headers:{'x-csrf-token':owner.csrfToken,'idempotency-key':randomUUID()},data:{amount:money(cents(original!.used)+30000000000n),expectedAmount:original!.allocated,reason:'Explicit supplier evidence browser test envelope'}})).status()).toBe(200);
  const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
  const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,'Nhà cung cấp kiểm thử gửi thủ công','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id;
  const sku=`BROWSER-SEND-${randomUUID().slice(0,8)}`,product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Phụ kiện kiểm thử chứng từ gửi nhà cung cấp','ACCESSORY',$2,100,'ACTIVE') RETURNING id",[sku,category])).rows[0].id;
  const warehouse=await login('warehouse');
  const created=await page.request.post('/api/purchase-orders',{headers:{'x-csrf-token':warehouse.csrfToken,'idempotency-key':randomUUID()},data:{supplierId:supplier,lines:[{productId:product,quantity:2,unitCost:'120.25'}]}});expect(created.status()).toBe(201);const po=await created.json();
  const submitted=await page.request.post(`/api/purchase-orders/${po.id}/submit`,{headers:{'x-csrf-token':warehouse.csrfToken,'idempotency-key':randomUUID()},data:{expectedVersion:1}});expect(submitted.status()).toBe(201);const approval=await submitted.json();
  const manager=await login('manager');expect((await page.request.post(`/api/purchase-approvals/${approval.approvalId}/decision`,{headers:{'x-csrf-token':manager.csrfToken,'idempotency-key':randomUUID()},data:{expectedVersion:2,decision:'APPROVED',reason:'Source and monthly budget reviewed before manual supplier send'}})).status()).toBe(201);
  const before=await(await request.get(`/api/purchase-budgets/${original!.period}`)).json();const stock=(await db.query('SELECT * FROM inventories ORDER BY product_id')).rows;
  await login('warehouse');await page.goto(`/management/purchase-orders/${po.id}`);
  await expect(page.getByRole('heading',{name:'Ghi nhận gửi thủ công cho NCC',exact:true})).toBeVisible();
  await expect(page.getByText('Gửi đơn qua kênh của bạn trước, rồi ghi nhận bằng chứng tại đây. Thao tác này không tự gửi email hay gọi cổng nhà cung cấp.',{exact:true})).toBeVisible();
  await page.getByLabel('Kênh đã gửi',{exact:true}).selectOption('SUPPLIER_PORTAL');
  const reference=`PORTAL-${randomUUID().replaceAll('-','')}${'X'.repeat(121)}`;await page.getByLabel('Mã tham chiếu gửi',{exact:true}).fill(reference);
  const instant=(await db.query('SELECT clock_timestamp() now')).rows[0].now.toISOString();
  const local=await page.evaluate(iso=>{const d=new Date(iso);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,23);},instant);
  await page.getByLabel('Thời điểm thực tế đã gửi',{exact:true}).fill(local);
  await page.getByLabel('URL bằng chứng gửi (HTTPS)',{exact:true}).fill('https://evidence.example.test/browser-supplier-send');
  await page.getByLabel('URL bằng chứng gửi (HTTPS)',{exact:true}).focus();await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Ghi nhận đã gửi NCC',exact:true})).toBeFocused();
  async function widths(prefix:string){for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);if(width===390||width===1440)await page.screenshot({path:`test-results/${prefix}-${width}.png`,fullPage:true});}}
  const future=await page.evaluate(()=>{const d=new Date(Date.now()+86400000);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,23);});
  await page.getByLabel('Thời điểm thực tế đã gửi',{exact:true}).fill(future);
  const rejected=page.waitForResponse(r=>r.url().endsWith(`/api/purchase-orders/${po.id}/supplier-send`)&&r.request().method()==='POST');await page.getByRole('button',{name:'Ghi nhận đã gửi NCC',exact:true}).click();expect((await rejected).status()).toBe(400);
  await expect(page.getByRole('alert')).toContainText('Thời điểm gửi phải từ lúc được duyệt đến hiện tại.');expect((await db.query('SELECT status,version FROM purchase_orders WHERE id=$1',[po.id])).rows[0]).toEqual({status:'APPROVED',version:3});
  await page.getByLabel('Thời điểm thực tế đã gửi',{exact:true}).fill(local);await expect(page.getByRole('alert')).toHaveCount(0);
  await widths('supplier-send-form');const posted=page.waitForResponse(r=>r.url().endsWith(`/api/purchase-orders/${po.id}/supplier-send`)&&r.request().method()==='POST');await page.getByRole('button',{name:'Ghi nhận đã gửi NCC',exact:true}).click();expect((await posted).status()).toBe(201);
  await expect(page.getByText('Đã gửi nhà cung cấp',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Ghi nhận đã gửi NCC',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Chứng từ gửi đã ghi nhận',exact:true})).toBeVisible();await expect(page.getByText(reference,{exact:true})).toBeVisible();
  expect((await(await request.get(`/api/purchase-budgets/${original!.period}`)).json()).used).toBe(before.used);
  await page.reload();await expect(page.getByText(reference,{exact:true})).toBeVisible();await page.getByText('Nội dung được ghi nhận theo bản duyệt',{exact:true}).click();await expect(page.getByText(`${sku} · Phụ kiện kiểm thử chứng từ gửi nhà cung cấp · 2 × 120,25 ₫`,{exact:true})).toBeVisible();
  await widths('supplier-send-record');await page.getByRole('link',{name:'Theo dõi vận chuyển nhập',exact:true}).click();
  await expect(page.getByLabel('Loại vận chuyển',{exact:true})).toHaveValue('INBOUND');await expect(page.getByLabel('ID đơn nguồn',{exact:true})).toHaveValue(po.id);
  const carrier=(await db.query("SELECT id FROM carriers WHERE status='ACTIVE' ORDER BY id LIMIT 1")).rows[0].id;
  await page.getByLabel('Hãng vận chuyển',{exact:true}).selectOption(carrier);const tracking=randomUUID();await page.getByLabel('Mã vận đơn',{exact:true}).fill(tracking);
  const shipping=page.waitForResponse(r=>r.url().endsWith('/api/shipments')&&r.request().method()==='POST');await page.getByRole('button',{name:'Tạo vận đơn',exact:true}).click();const shipment=await shipping;expect(shipment.status()).toBe(201);const {shipmentId}=await shipment.json();
  const row=page.getByRole('row').filter({hasText:tracking});await expect(row).toHaveCount(1);
  for(const status of ['HANDED_OVER','PARTIALLY_DELIVERED']){
   await row.getByRole('button',{name:'Cập nhật',exact:true}).click();await page.getByLabel('Trạng thái mới',{exact:true}).selectOption(status);await page.getByLabel('URL bằng chứng giao nhận (HTTPS)',{exact:true}).fill('https://evidence.example.test/inbound-arrival');
   const updated=page.waitForResponse(r=>r.url().endsWith(`/api/shipments/${shipmentId}`)&&r.request().method()==='PATCH');await page.getByRole('button',{name:'Lưu trạng thái',exact:true}).click();expect((await updated).status()).toBe(200);await expect(page.getByRole('heading',{name:`Cập nhật ${tracking}`,exact:true})).toHaveCount(0);
  }
  expect((await db.query('SELECT status,version FROM purchase_orders WHERE id=$1',[po.id])).rows[0]).toEqual({status:'SENT',version:4});
  expect((await db.query('SELECT count(*)::int n FROM goods_receipts WHERE purchase_order_id=$1',[po.id])).rows[0].n).toBe(0);expect((await db.query('SELECT * FROM inventories ORDER BY product_id')).rows).toEqual(stock);
  expect((await(await request.get(`/api/purchase-budgets/${original!.period}`)).json()).used).toBe(before.used);
  expect(errors).toEqual([]);expect(network).toEqual([]);expect(consoleErrors.filter(message=>!message.includes('status of 400'))).toEqual([]);expect(httpErrors).toEqual([]);
 }finally{
  try{expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
   if(original?.allocated!==null&&original?.allocated!==undefined){const current=await(await request.get(`/api/purchase-budgets/${original.period}`)).json();if(cents(original.allocated)>=cents(current.used)){const owner=await(await request.get('/api/auth/me')).json();expect((await request.put(`/api/purchase-budgets/${original.period}`,{headers:{'x-csrf-token':owner.csrfToken,'idempotency-key':randomUUID()},data:{amount:original.allocated,expectedAmount:current.allocated,reason:'Restore allocation without removing sent source commitment'}})).status()).toBe(200);}}
   // Retain SENT/partial transport fixture and its immutable history; do not fabricate a supplier cancellation.
  }finally{await db.end();}
 }
});
