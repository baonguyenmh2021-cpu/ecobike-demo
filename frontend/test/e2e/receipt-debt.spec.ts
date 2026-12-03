import {expect,test} from '@playwright/test';
import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
test('UC27 to UC40/41 confirms accepted supplier liability, posts a separate installment, then reconciles additional QC',async({page,request})=>{
 test.setTimeout(90_000);
 const name=process.env.DB_NAME??'';expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['127.0.0.1','localhost']).toContain(process.env.DB_HOST);
 expect((await(await request.get('/api/health/database')).json()).database.database).toBe(name);
 const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
 let original:{period:string;allocated:string|null;used:string}|undefined;
 const cents=(v:string)=>{const[w,f='']=v.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'))},money=(n:bigint)=>`${n/100n}.${(n%100n).toString().padStart(2,'0')}`;
 const errors:string[]=[],failed:string[]=[],httpErrors:string[]=[],consoleErrors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>failed.push(r.url()));page.on('response',r=>{if(r.status()>=400)httpErrors.push(`${r.status()} ${r.url()}`)});page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});
 async function login(actor:string){expect((await page.request.post('/api/auth/login',{data:{identifier:`demo_${actor}`,password:'Demo@1234'}})).status()).toBe(200);return(await page.request.get('/api/auth/me')).json();}
 async function post(path:string,data:unknown,session:{csrfToken:string}){const r=await page.request.post(path,{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data});expect(r.status()).toBe(201);return r.json();}
 async function widths(prefix:string){for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBeTruthy();if([390,1440].includes(width))await page.screenshot({path:`test-results/${prefix}-${width}.png`,fullPage:true});}}
 try{
  expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
  let session=await login('owner');original=await(await page.request.get('/api/purchase-budgets/current')).json();
  expect((await page.request.put(`/api/purchase-budgets/${original!.period}`,{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data:{amount:money(cents(original!.used)+30000000000n),expectedAmount:original!.allocated,reason:'Explicit isolated receipt-liability browser allocation'}})).status()).toBe(200);
  const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id,sku=`DEBT-QC-${randomUUID().slice(0,8)}`;
  const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,'Nhà cung cấp đối chiếu QC và công nợ','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id;
  const product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Phụ kiện theo dõi nghĩa vụ từ QC đạt','ACCESSORY',$2,500,'ACTIVE') RETURNING id",[sku,category])).rows[0].id;
  session=await login('warehouse');const po=await post('/api/purchase-orders',{supplierId:supplier,lines:[{productId:product,quantity:5,unitCost:'200.00'}]},session),submitted=await post(`/api/purchase-orders/${po.id}/submit`,{expectedVersion:1},session);
  session=await login('manager');await post(`/api/purchase-approvals/${submitted.approvalId}/decision`,{expectedVersion:2,decision:'APPROVED',reason:'Check approval and commitment before receipt liability'},session);
  session=await login('warehouse');await post(`/api/purchase-orders/${po.id}/supplier-send`,{expectedVersion:3,channel:'IN_PERSON',reference:`SOURCE-${randomUUID()}`,evidenceUrl:'https://evidence.example.test/supplier-send',sentAt:(await db.query('SELECT clock_timestamp() now')).rows[0].now.toISOString()},session);
  const shipping=await(await page.request.get('/api/shipments?page=1')).json();expect(shipping.carriers.length).toBeGreaterThan(0);
  const shipment=await post('/api/shipments',{shipmentType:'INBOUND',sourceId:po.id,carrierId:shipping.carriers[0].id,trackingCode:'DEBT-ARRIVAL-'+randomUUID()},session);
  for(const [expectedStatus,status] of [['PENDING','HANDED_OVER'],['HANDED_OVER','DELIVERED']])expect((await page.request.patch(`/api/shipments/${shipment.shipmentId}`,{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data:{expectedStatus,status,proofUrl:'https://evidence.example.test/supplier-arrival'}})).status()).toBe(200);
  expect((await db.query('SELECT count(*)::int n FROM inventories WHERE product_id=$1',[product])).rows[0].n).toBe(0);
  const poItem=(await db.query('SELECT id FROM purchase_order_items WHERE purchase_order_id=$1',[po.id])).rows[0].id;
  const receipt=await post('/api/goods-receipts',{purchaseOrderId:po.id,expectedVersion:4,lines:[{purchaseOrderItemId:poItem,received:5,accepted:3,rejected:1,pending:1,note:'Physical receipt checked against QC counts',vehicles:[]}]},session);
  const source=(await db.query('SELECT * FROM purchase_orders WHERE id=$1',[po.id])).rows[0],stock=(await db.query('SELECT * FROM inventories WHERE product_id=$1',[product])).rows[0];
  session=await login('accountant');await page.goto(`/management/receipt-debts?receiptId=${receipt.id}`);await expect(page.getByRole('heading',{name:'Xác nhận khoản phải trả'})).toBeVisible();await expect(page.getByText('Chưa có khoản nợ',{exact:true})).toHaveCount(2);
  const reference='INVOICE-'+('R'.repeat(152));await page.getByLabel('Mã chứng từ nhà cung cấp').fill(reference);await page.getByLabel('URL bằng chứng (HTTPS)',{exact:true}).fill('https://evidence.example.test/accepted-liability');await page.getByLabel('Nội dung đối chiếu').fill('Kế toán kiểm tra chứng từ và chỉ xác nhận 3 phụ kiện QC đạt.');
  await widths('receipt-debt-form');const confirmed=page.waitForResponse(r=>r.url().endsWith(`/api/goods-receipts/${receipt.id}/supplier-debt`)&&r.request().method()==='POST');await page.getByRole('button',{name:'Xác nhận ghi nợ theo QC đạt'}).focus();await page.keyboard.press('Enter');const response=await confirmed;expect(response.status()).toBe(201);const debt=await response.json();expect(debt.totalAmount).toBe('600.00');
  await expect(page.getByText('Đã xác nhận công nợ, chưa chi tiền.',{exact:false})).toBeVisible();await expect(page.getByText('Đã ghi đủ giá trị QC đạt hiện tại; chưa có phần đạt bổ sung.')).toBeVisible();await page.reload();await expect(page.getByText(reference,{exact:false})).toBeVisible();await widths('receipt-debt-record');
  expect((await db.query('SELECT * FROM inventories WHERE product_id=$1',[product])).rows[0]).toEqual(stock);expect((await db.query('SELECT * FROM purchase_orders WHERE id=$1',[po.id])).rows[0]).toEqual(source);
  expect((await db.query('SELECT count(*)::int n FROM debt_payments WHERE debt_id=$1',[debt.debtId])).rows[0].n).toBe(0);
  const installment=await post(`/api/debts/${debt.debtId}/payments`,{amount:'200.00',cashAccount:'BANK'},session);expect(installment.changed).toBe(true);
  session=await login('warehouse');const item=(await db.query('SELECT id FROM goods_receipt_items WHERE goods_receipt_id=$1',[receipt.id])).rows[0].id;
  await post(`/api/goods-receipts/${receipt.id}/qc`,{itemId:item,expectedPending:1,accepted:1,rejected:0,note:'One additional accessory passed QC',vehicles:[]},session);
  await login('accountant');await page.goto(`/management/receipt-debts?receiptId=${receipt.id}`);await expect(page.getByRole('heading',{name:'Xác nhận phần QC đạt bổ sung'})).toBeVisible();
  await page.getByLabel('Mã chứng từ nhà cung cấp').fill('INVOICE-ADDENDUM-'+randomUUID());await page.getByLabel('URL bằng chứng (HTTPS)',{exact:true}).fill('https://evidence.example.test/accepted-addendum');await page.getByLabel('Nội dung đối chiếu').fill('Xác nhận thêm một phụ kiện đạt, giữ nguyên khoản đã trả.');await page.getByRole('button',{name:'Xác nhận ghi nợ theo QC đạt'}).click();await expect(page.getByText('Đã xác nhận công nợ, chưa chi tiền.',{exact:false})).toBeVisible();
  const final=(await db.query('SELECT total_amount,paid_amount,status FROM debts WHERE id=$1',[debt.debtId])).rows[0];expect(final).toEqual({total_amount:'800.00',paid_amount:'200.00',status:'PARTIALLY_PAID'});
  expect((await db.query('SELECT count(*)::int n FROM debt_payments WHERE debt_id=$1',[debt.debtId])).rows[0].n).toBe(1);
  expect((await db.query('SELECT count(*)::int n FROM debts WHERE source_type=$1 AND source_id=$2',['GOODS_RECEIPT',receipt.id])).rows[0].n).toBe(1);
  expect((await db.query('SELECT status FROM shipments WHERE id=$1',[shipment.shipmentId])).rows[0].status).toBe('DELIVERED');
  await page.getByRole('link',{name:'Xem khoản nợ',exact:true}).click();await expect(page.getByRole('heading',{name:'Đối chiếu chứng từ nguồn'})).toBeVisible();await expect(page.getByText('Đã khớp đối tác.',{exact:false})).toBeVisible();await expect(page.getByRole('cell',{name:'demo_accountant',exact:true})).toBeVisible();await widths('receipt-debt-source');
  expect(errors).toEqual([]);expect(failed).toEqual([]);expect(httpErrors).toEqual([]);expect(consoleErrors).toEqual([]);
 }finally{try{if(original?.allocated!==null&&original){const owner=await login('owner'),current=await(await page.request.get(`/api/purchase-budgets/${original.period}`)).json();if(cents(original.allocated)>=cents(current.used))expect((await page.request.put(`/api/purchase-budgets/${original.period}`,{headers:{'x-csrf-token':owner.csrfToken,'idempotency-key':randomUUID()},data:{amount:original.allocated,expectedAmount:current.allocated,reason:'Restore allocation without losing retained obligations'}})).status()).toBe(200);}}finally{await db.end();}}
});
