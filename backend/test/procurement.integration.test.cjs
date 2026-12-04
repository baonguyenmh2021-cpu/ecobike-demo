const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');
const {AppModule}=require('../dist/app.module');
const {DatabaseService}=require('../dist/database/database.service');
const {PurchaseApprovalRequestsService}=require('../dist/modules/approvals/purchase-approval-requests.service');
const {configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');

async function setup(){
  assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));
  assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED,'true');
  const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);
  const db=app.get(DatabaseService),base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
  const prefix=`UC31-${randomUUID()}`;
  const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,$1,'ACTIVE') RETURNING id",[prefix])).rows[0].id;
  const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
  const product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Procurement fixture','ACCESSORY',$2,100,'ACTIVE') RETURNING id",[prefix,category])).rows[0].id;
  async function login(identifier){const response=await fetch(`${base}/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier,password:'Demo@1234'})});assert.equal(response.status,200);return response.headers.get('set-cookie').split(';')[0];}
  const cookie=await login('demo_warehouse'),session=await (await fetch(`${base}/auth/me`,{headers:{cookie}})).json();
  const send=(path,body,key=randomUUID(),csrf=session.csrfToken,actorCookie=cookie)=>fetch(`${base}/purchase-orders${path}`,{method:'POST',headers:{cookie:actorCookie,'content-type':'application/json','x-csrf-token':csrf,'idempotency-key':key},body:JSON.stringify(body)});
  const get=path=>fetch(`${base}/purchase-orders${path}`,{headers:{cookie}});
  const input={supplierId:supplier,lines:[{productId:product,quantity:2,unitCost:'100.25'}]};
  const cleanup=async()=>{try{
    assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
    const ids=(await db.query('SELECT id FROM purchase_orders WHERE supplier_id=$1',[supplier])).rows.map(row=>row.id);
    await db.query("DELETE FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=ANY($1::bigint[]) AND status='SUBMITTED'",[ids]);
    await db.query('DELETE FROM purchase_order_items WHERE purchase_order_id=ANY($1::bigint[])',[ids]);
    await db.query('DELETE FROM purchase_orders WHERE id=ANY($1::bigint[])',[ids]);
    await db.query('DELETE FROM products WHERE id=$1',[product]);await db.query('DELETE FROM suppliers WHERE id=$1',[supplier]);
  }finally{await app.close();}};
  return {app,db,base,supplier,product,prefix,cookie,session,send,get,input,login,cleanup};
}

test('UC31 draft/submit enforces permission, CSRF, validation, exact prices, atomic idempotency and no premature shipping',async()=>{
  const c=await setup();const {db,base,supplier,product,send,get,input,login,cleanup}=c;
  try{
    assert.equal((await fetch(`${base}/purchase-orders`)).status,401);
    const customer=await login('demo_user');
    for(const path of ['','/options','/1'])assert.equal((await fetch(`${base}/purchase-orders${path}`,{headers:{cookie:customer}})).status,403);
    assert.equal((await send('',input,randomUUID(),c.session.csrfToken,customer)).status,403);
    assert.equal((await send('',input,randomUUID(),'invalid')).status,403);
    assert.equal((await send('',input,'bad-key')).status,400);
    for(const body of [{...input,status:'APPROVED'},{...input,supplierId:'9223372036854775808'}, {...input,lines:[]},
      {...input,lines:[{...input.lines[0],quantity:0}]},{...input,lines:[{...input.lines[0],quantity:1.5}]},
      {...input,lines:[{...input.lines[0],unitCost:'0.001'}]},{...input,lines:[{...input.lines[0],unitCost:-1}]},
      {...input,lines:[...input.lines,...input.lines]},{...input,lines:[{...input.lines[0],quantity:2,unitCost:'9999999999999999.99'}]}])assert.equal((await send('',body)).status,400);
    await db.query("UPDATE suppliers SET status='INACTIVE' WHERE id=$1",[supplier]);assert.equal((await send('',input)).status,409);
    await db.query("UPDATE suppliers SET status='ACTIVE' WHERE id=$1",[supplier]);
    const stock=(await db.query('SELECT * FROM inventories ORDER BY product_id')).rows;
    const key=randomUUID(),responses=await Promise.all([send('',input,key),send('',input,key)]);assert.ok(responses.every(r=>r.status===201));
    const created=await Promise.all(responses.map(r=>r.json()));assert.equal(created[0].id,created[1].id);assert.equal(created[0].total,'200.50');
    const id=created[0].id;assert.equal((await send('',{...input,lines:[{...input.lines[0],quantity:3}]},key)).status,409);
    assert.equal((await db.query('SELECT count(*)::int n FROM purchase_orders WHERE supplier_id=$1',[supplier])).rows[0].n,1);
    const options=await (await get(`/options?productQuery=${c.prefix}&supplierQuery=${c.prefix}`)).json();
    assert.equal(options.products[0].id,product);assert.equal(options.suppliers[0].id,supplier);
    assert.ok(!('cost_price_reference' in options.products[0]));
    await db.query('UPDATE products SET cost_price_reference=999 WHERE id=$1',[product]);
    const detail=await (await get('/'+id)).json();assert.equal(detail.lines[0].unitCost,'100.25');assert.equal(detail.approval,null);assert.equal(detail.status,'DRAFT');
    const submitKey=randomUUID(),submitted=await Promise.all([send(`/${id}/submit`,{expectedVersion:1},submitKey),send(`/${id}/submit`,{expectedVersion:1},submitKey)]);
    assert.ok(submitted.every(r=>r.status===201));const results=await Promise.all(submitted.map(r=>r.json()));assert.equal(results[0].approvalId,results[1].approvalId);
    assert.equal(results[0].status,'SUBMITTED');assert.equal(results[0].version,2);assert.equal(results[0].approvalUseCase,'UC50');
    assert.equal((await send(`/${id}/submit`,{expectedVersion:1})).status,409);
    assert.equal((await send(`/${id}/submit`,{expectedVersion:2},submitKey)).status,409);
    const approval=(await db.query('SELECT requested_amount,requested_version,request_payload FROM approval_requests WHERE id=$1',[results[0].approvalId])).rows[0];
    assert.equal(approval.requested_amount,'200.50');assert.equal(approval.requested_version,2);assert.equal(approval.request_payload.lines[0].unitCost,'100.25');
    assert.equal((await db.query('SELECT approved_at FROM purchase_orders WHERE id=$1',[id])).rows[0].approved_at,null);
    const carrier=(await db.query("SELECT id FROM carriers WHERE status='ACTIVE' ORDER BY id LIMIT 1")).rows[0].id;
    const shipping=await fetch(`${base}/shipments`,{method:'POST',headers:{cookie:c.cookie,'content-type':'application/json','x-csrf-token':c.session.csrfToken,'idempotency-key':randomUUID()},body:JSON.stringify({shipmentType:'INBOUND',sourceId:id,carrierId:carrier,trackingCode:randomUUID()})});assert.equal(shipping.status,409);
    assert.deepEqual((await db.query('SELECT * FROM inventories ORDER BY product_id')).rows,stock);
    for(const table of ['goods_receipts','debts']){
      const query=table==='goods_receipts'?'SELECT count(*)::int n FROM goods_receipts WHERE purchase_order_id=$1':"SELECT count(*)::int n FROM debts WHERE source_type='PURCHASE_ORDER' AND source_id=$1";
      assert.equal((await db.query(query,[id])).rows[0].n,0);
    }
    for(const query of ['page=0','status=UNKNOWN','page=1&page=2','extra=1'])assert.equal((await get('?'+query)).status,400);
    assert.equal((await get('/9223372036854775808')).status,400);
    const after=await (await get('/'+id)).json();assert.equal(after.approval.approvalUseCase,'UC50');
  }finally{await cleanup();}
});

test('UC31 approval routing includes the limit, routes above it to owner, and competing submits create one request',async()=>{
  const {db,send,input,supplier,get,cleanup}=await setup();
  try{
    const setting=(await db.query("SELECT setting_value FROM system_settings WHERE setting_key='MANAGER_PO_LIMIT'")).rows[0].setting_value;
    const [whole,fraction='']=setting.split('.'),limit=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
    for(const [amount,route] of [[limit,'UC50'],[limit+1n,'UC58']]){
      const unitCost=`${amount/100n}.${(amount%100n).toString().padStart(2,'0')}`;
      const response=await send('',{...input,lines:[{...input.lines[0],quantity:1,unitCost}]});assert.equal(response.status,201);const created=await response.json();
      const responses=await Promise.all([send(`/${created.id}/submit`,{expectedVersion:1}),send(`/${created.id}/submit`,{expectedVersion:1})]);
      assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);const result=await responses.find(r=>r.status===201).json();assert.equal(result.approvalUseCase,route);
      assert.equal((await db.query("SELECT count(*)::int n FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1",[created.id])).rows[0].n,1);
    }
    const actor=(await db.query('SELECT created_by FROM purchase_orders WHERE supplier_id=$1 LIMIT 1',[supplier])).rows[0].created_by;
    await db.query("INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount) SELECT $1||n,$2,$3,'DRAFT',0 FROM generate_series(1,21)n",[randomUUID(),supplier,actor]);
    const a=await (await get('?status=DRAFT')).json(),b=await (await get('?status=DRAFT&page=2')).json();
    assert.equal(a.orders.length,20);assert.ok(b.orders.length>0);const all=[...a.orders,...b.orders];
    assert.equal(new Set(all.map(row=>row.id)).size,all.length);
    for(let i=1;i<all.length;i++)assert.ok(BigInt(all[i-1].id)>BigInt(all[i].id));
  }finally{await cleanup();}
});

test('UC31 failed submission leaves draft, version and approval request unchanged',async()=>{
  const {app,db,send,input,supplier,product,cleanup}=await setup();
  const requests=app.get(PurchaseApprovalRequestsService),original=requests.create;
  try{
    const created=await (await send('',input)).json();
    await db.query("UPDATE suppliers SET status='INACTIVE' WHERE id=$1",[supplier]);assert.equal((await send(`/${created.id}/submit`,{expectedVersion:1})).status,409);
    await db.query("UPDATE suppliers SET status='ACTIVE' WHERE id=$1",[supplier]);
    await db.query("UPDATE products SET status='INACTIVE' WHERE id=$1",[product]);assert.equal((await send(`/${created.id}/submit`,{expectedVersion:1})).status,409);
    await db.query("UPDATE products SET status='ACTIVE' WHERE id=$1",[product]);
    const setting=(await db.query("SELECT setting_value FROM system_settings WHERE setting_key='MANAGER_PO_LIMIT'")).rows[0].setting_value;
    try{
      await db.query("UPDATE system_settings SET setting_value='invalid' WHERE setting_key='MANAGER_PO_LIMIT'");
      assert.equal((await send(`/${created.id}/submit`,{expectedVersion:1})).status,503);
    }finally{await db.query("UPDATE system_settings SET setting_value=$1 WHERE setting_key='MANAGER_PO_LIMIT'",[setting]);}
    requests.create=async function(...args){await original.apply(this,args);throw Error('Injected failure after approval insert');};
    assert.equal((await send(`/${created.id}/submit`,{expectedVersion:1})).status,500);
    const state=(await db.query('SELECT status,version FROM purchase_orders WHERE id=$1',[created.id])).rows[0];assert.deepEqual(state,{status:'DRAFT',version:1});
    assert.equal((await db.query("SELECT count(*)::int n FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1",[created.id])).rows[0].n,0);
    requests.create=original;
    const key=randomUUID();const result=await send(`/${created.id}/submit`,{expectedVersion:1},key);assert.equal(result.status,201);
  }finally{requests.create=original;await cleanup();}
});
