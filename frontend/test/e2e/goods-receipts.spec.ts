import {expect,test} from '@playwright/test';
import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
test('UC27 receives a real approved/sent PO with mixed QC, accepted-only valuation and responsive persisted evidence',async({page,request})=>{
 test.setTimeout(90_000);
 const name=process.env.DB_NAME??'';expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['127.0.0.1','localhost']).toContain(process.env.DB_HOST);
 expect((await(await request.get('/api/health/database')).json()).database.database).toBe(name);
 const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
 const errors:string[]=[],failed:string[]=[],consoleErrors:string[]=[],httpErrors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>failed.push(r.url()));page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});page.on('response',r=>{if(r.status()>=400)httpErrors.push(`${r.status()} ${r.url()}`)});
 let original:{period:string;allocated:string|null;used:string}|undefined;
 const cents=(value:string)=>{const[w,f='']=value.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'))};
 const money=(n:bigint)=>`${n/100n}.${(n%100n).toString().padStart(2,'0')}`;
 async function login(actor:string){expect((await page.request.post('/api/auth/login',{data:{identifier:`demo_${actor}`,password:'Demo@1234'}})).status()).toBe(200);return(await page.request.get('/api/auth/me')).json();}
 async function post(path:string,data:unknown,session:{csrfToken:string}){const r=await page.request.post(path,{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data});expect(r.status()).toBe(201);return r.json();}
 try{
  expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
  await login('owner');original=await(await page.request.get('/api/purchase-budgets/current')).json();let session=await(await page.request.get('/api/auth/me')).json();
  expect((await page.request.put(`/api/purchase-budgets/${original!.period}`,{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data:{amount:money(cents(original!.used)+30000000000n),expectedAmount:original!.allocated,reason:'Explicit isolated UC27 browser funding envelope'}})).status()).toBe(200);
  const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
  const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,'Nhà cung cấp kiểm thử QC','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id;
  const sku=`QC-${randomUUID().slice(0,8)}`,product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Phụ kiện nhận từng đợt và kiểm định chất lượng','ACCESSORY',$2,500,'ACTIVE') RETURNING id",[sku,category])).rows[0].id;
  await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost) VALUES ($1,10,1,2,100)',[product]);
  session=await login('warehouse');const po=await post('/api/purchase-orders',{supplierId:supplier,lines:[{productId:product,quantity:8,unitCost:'200.00'}]},session);
  const submitted=await post(`/api/purchase-orders/${po.id}/submit`,{expectedVersion:1},session);
  session=await login('manager');await post(`/api/purchase-approvals/${submitted.approvalId}/decision`,{expectedVersion:2,decision:'APPROVED',reason:'Check real source and budget before receipt'},session);
  session=await login('warehouse');await post(`/api/purchase-orders/${po.id}/supplier-send`,{expectedVersion:3,channel:'IN_PERSON',reference:`DELIVERY-NOTE-${randomUUID()}`,evidenceUrl:'https://evidence.example.test/uc27-supplier-send',sentAt:(await db.query('SELECT clock_timestamp() now')).rows[0].now.toISOString()},session);
  const shipping=await(await page.request.get('/api/shipments?page=1')).json();expect(shipping.carriers.length).toBeGreaterThan(0);
  const inbound=await post('/api/shipments',{shipmentType:'INBOUND',sourceId:po.id,carrierId:shipping.carriers[0].id,trackingCode:`QC-INBOUND-${randomUUID()}`},session);
  for(const [expectedStatus,status] of [['PENDING','HANDED_OVER'],['HANDED_OVER','PARTIALLY_DELIVERED']])expect((await page.request.patch(`/api/shipments/${inbound.shipmentId}`,{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data:{expectedStatus,status,proofUrl:'https://evidence.example.test/uc27-partial-arrival'}})).status()).toBe(200);
  expect((await db.query('SELECT quantity_on_hand FROM inventories WHERE product_id=$1',[product])).rows[0].quantity_on_hand).toBe(10);
  const source=(await db.query('SELECT * FROM purchase_orders WHERE id=$1',[po.id])).rows[0];
  await page.goto(`/management/purchase-orders/${po.id}`);await page.getByRole('link',{name:'Đối chiếu nhận hàng & QC'}).click();
  await expect(page.getByRole('heading',{name:'Nhận hàng & kiểm định'})).toBeVisible();await expect(page.getByText('Chưa có phiếu nhận trên trang này.')).toBeVisible();
  await page.getByLabel('Dòng đơn nhập').selectOption({label:`${sku} · còn 8`});await page.getByLabel('Số thực nhận',{exact:true}).fill('5');await page.getByLabel('QC đạt',{exact:true}).fill('3');await page.getByLabel('Bị loại',{exact:true}).fill('1');
  await expect(page.getByRole('button',{name:'Ghi nhận nhập kho'})).toBeDisabled();await page.getByLabel('Chờ QC',{exact:true}).fill('1');await page.getByLabel('Ghi chú kiểm định').fill('Đã đối chiếu thực nhận: 3 đạt, 1 bị loại, 1 chờ QC.');
  for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();if([390,1440].includes(width))await page.screenshot({path:`test-results/receipt-form-${width}.png`,fullPage:true});}
  await page.getByRole('button',{name:'Ghi nhận nhập kho'}).focus();await expect(page.getByRole('button',{name:'Ghi nhận nhập kho'})).toBeFocused();await page.keyboard.press('Enter');
  await expect(page.getByText('Đã nhập kho.',{exact:false})).toBeVisible();await expect(page.getByRole('heading',{name:`${po.code} · Đã nhận một phần`})).toBeVisible();
  const stock=(await db.query('SELECT * FROM inventories WHERE product_id=$1',[product])).rows[0];expect(stock.quantity_on_hand).toBe(15);expect(stock.quarantine_quantity).toBe(4);expect(stock.reserved_quantity).toBe(1);expect(stock.average_unit_cost).toBe('127.27');
  const changed=(await db.query('SELECT * FROM purchase_orders WHERE id=$1',[po.id])).rows[0];expect(changed.version).toBe(5);expect(changed.total_amount).toBe(source.total_amount);expect(changed.approved_at).toEqual(source.approved_at);
  await page.getByRole('link',{name:'Xem phiếu vừa ghi nhận'}).click();await expect(page.getByRole('heading',{name:'Kết quả QC đã ghi nhận'})).toBeVisible();await page.reload();await expect(page.getByText('Đã đối chiếu thực nhận: 3 đạt, 1 bị loại, 1 chờ QC.',{exact:true})).toBeVisible();
  for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();if([390,1440].includes(width))await page.screenshot({path:`test-results/receipt-detail-${width}.png`,fullPage:true});}
  await page.getByRole('button',{name:`Kiểm định hàng chờ · ${sku}`}).click();await page.getByLabel('Số chờ chuyển đạt').fill('1');await page.getByLabel('Biên bản QC bổ sung').fill('Kiểm định bổ sung đã đạt, giải phóng một phụ kiện.');
  for(const width of [390,1440]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();await page.screenshot({path:`test-results/receipt-qc-${width}.png`,fullPage:true});}
  await page.getByRole('button',{name:'Lưu QC bổ sung'}).click();await expect(page.getByText('Đã lưu QC bổ sung. Không nhập tồn vật lý lần nữa.')).toBeVisible();
  await expect(page.getByRole('button',{name:`Kiểm định hàng chờ · ${sku}`})).toHaveCount(0);
  const afterQc=(await db.query('SELECT * FROM inventories WHERE product_id=$1',[product])).rows[0];expect(afterQc.quantity_on_hand).toBe(15);expect(afterQc.quarantine_quantity).toBe(3);expect(afterQc.average_unit_cost).toBe('133.33');
  expect((await db.query('SELECT version FROM purchase_orders WHERE id=$1',[po.id])).rows[0].version).toBe(5);
  expect((await db.query('SELECT status FROM shipments WHERE id=$1',[inbound.shipmentId])).rows[0].status).toBe('PARTIALLY_DELIVERED');
  // Exercise the serial form and supplemental per-vehicle QC through the same real approval/send flow.
  const vehicleSku=`QC-XE-${randomUUID().slice(0,8)}`,vehicleProduct=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,vehicle_type_id,list_price,status) VALUES ($1,'Xe kiểm thử số khung và kiểm định','VEHICLE',$2,(SELECT id FROM vehicle_types ORDER BY id LIMIT 1),1000,'ACTIVE') RETURNING id",[vehicleSku,category])).rows[0].id;
  session=await login('warehouse');const vehiclePo=await post('/api/purchase-orders',{supplierId:supplier,lines:[{productId:vehicleProduct,quantity:3,unitCost:'500.25'}]},session),vehicleSubmitted=await post(`/api/purchase-orders/${vehiclePo.id}/submit`,{expectedVersion:1},session);
  session=await login('manager');await post(`/api/purchase-approvals/${vehicleSubmitted.approvalId}/decision`,{expectedVersion:2,decision:'APPROVED',reason:'Vehicle source and allocation checked'},session);
  session=await login('warehouse');await post(`/api/purchase-orders/${vehiclePo.id}/supplier-send`,{expectedVersion:3,channel:'IN_PERSON',reference:`VEHICLE-DELIVERY-${randomUUID()}`,evidenceUrl:'https://evidence.example.test/uc27-vehicle-send',sentAt:(await db.query('SELECT clock_timestamp() now')).rows[0].now.toISOString()},session);
  await page.goto(`/management/goods-receipts?purchaseOrderId=${vehiclePo.id}`);await page.getByLabel('Dòng đơn nhập').selectOption({label:`${vehicleSku} · còn 3`});await page.getByLabel('Số thực nhận',{exact:true}).fill('3');await page.getByLabel('QC đạt',{exact:true}).fill('1');await page.getByLabel('Bị loại',{exact:true}).fill('1');await page.getByLabel('Chờ QC',{exact:true}).fill('1');await page.getByLabel('Ghi chú kiểm định').fill('Đối chiếu từng xe: một đạt, một loại và một chờ kiểm định.');
  const frames=[randomUUID(),randomUUID(),randomUUID()];for(let i=0;i<3;i++){await page.getByLabel(`Số khung xe ${i+1}`,{exact:true}).fill(frames[i]);await page.getByLabel(`QC xe ${i+1}`,{exact:true}).selectOption(['ACCEPTED','REJECTED','PENDING'][i]);}
  await page.getByRole('button',{name:'Ghi nhận nhập kho'}).click();await page.getByRole('link',{name:'Xem phiếu vừa ghi nhận'}).click();await page.getByRole('button',{name:`Kiểm định hàng chờ · ${vehicleSku}`}).click();
  await page.getByLabel(`Kết quả QC ${frames[2]}`,{exact:true}).selectOption('ACCEPTED');await page.getByLabel('Biên bản QC bổ sung').fill('Kiểm định xe theo đúng số khung đã chọn.');await page.screenshot({path:'test-results/receipt-vehicle-qc-1440.png',fullPage:true});
  await page.getByRole('button',{name:'Lưu QC bổ sung'}).click();await expect(page.getByText('Đã lưu QC bổ sung. Không nhập tồn vật lý lần nữa.')).toBeVisible();
  const vehicleStock=(await db.query('SELECT * FROM inventories WHERE product_id=$1',[vehicleProduct])).rows[0];expect(vehicleStock.quantity_on_hand).toBe(3);expect(vehicleStock.quarantine_quantity).toBe(1);expect(vehicleStock.average_unit_cost).toBe('500.25');
  expect((await db.query('SELECT status FROM vehicle_units WHERE product_id=$1 ORDER BY id',[vehicleProduct])).rows.map(v=>v.status)).toEqual(['AVAILABLE','UNSELLABLE','AVAILABLE']);
  expect(errors).toEqual([]);expect(failed).toEqual([]);expect(consoleErrors).toEqual([]);expect(httpErrors).toEqual([]);
 }finally{
  try{if(original?.allocated!==null&&original){const owner=await login('owner'),current=await(await page.request.get(`/api/purchase-budgets/${original.period}`)).json();if(cents(original.allocated)>=cents(current.used))expect((await page.request.put(`/api/purchase-budgets/${original.period}`,{headers:{'x-csrf-token':owner.csrfToken,'idempotency-key':randomUUID()},data:{amount:original.allocated,expectedAmount:current.allocated,reason:'Restore allocation where retained receipt commitments permit'}})).status()).toBe(200);}}
  finally{await db.end();}
 }
});
