const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict');const {test}=require('node:test');const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');const {AppModule}=require('../dist/app.module');
const {DatabaseService}=require('../dist/database/database.service');
const {PurchaseOrderApprovalStateService}=require('../dist/modules/procurement/purchase-order-approval-state.service');
const {configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');
const cents=value=>{const[w,f='']=value.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'));};
const money=n=>`${n/100n}.${(n%100n).toString().padStart(2,'0')}`;
async function setup(){
 assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED,'true');
 const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);
 try{
  const db=app.get(DatabaseService),base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
  const actors={};for(const actor of ['warehouse','manager','owner','user']){
   const r=await fetch(`${base}/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:`demo_${actor}`,password:'Demo@1234'})});assert.equal(r.status,200);
   const cookie=r.headers.get('set-cookie').split(';')[0],session=await(await fetch(`${base}/auth/me`,{headers:{cookie}})).json();actors[actor]={cookie,...session};
  }
  const send=(actor,path,body,key=randomUUID(),csrf=actors[actor].csrfToken,method='POST')=>fetch(base+path,{method,headers:{cookie:actors[actor].cookie,'x-csrf-token':csrf,'idempotency-key':key,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const get=path=>send('warehouse',path,undefined,randomUUID(),actors.warehouse.csrfToken,'GET');
  const original=await(await send('owner','/purchase-budgets/current',undefined,randomUUID(),actors.owner.csrfToken,'GET')).json();
  const budget=async()=>{const r=await send('owner',`/purchase-budgets/${original.period}`,undefined,randomUUID(),actors.owner.csrfToken,'GET');assert.equal(r.status,200);return r.json();};
  const configured=await send('owner',`/purchase-budgets/${original.period}`,{amount:money(cents(original.used)+30000000000n),expectedAmount:original.allocated,reason:'Explicit isolated supplier send test allocation'},randomUUID(),actors.owner.csrfToken,'PUT');assert.equal(configured.status,200);
  const prefix=`SEND-${randomUUID()}`,supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,$1,'ACTIVE') RETURNING id",[prefix])).rows[0].id;
  const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
  const product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Supplier send fixture','ACCESSORY',$2,100,'ACTIVE') RETURNING id",[prefix,category])).rows[0].id;
  const orders=[];
  const draft=async()=>{const r=await send('warehouse','/purchase-orders',{supplierId:supplier,lines:[{productId:product,quantity:2,unitCost:'120.25'}]});assert.equal(r.status,201);const po=await r.json();orders.push(po.id);return po;};
  const submit=async po=>{const r=await send('warehouse',`/purchase-orders/${po.id}/submit`,{expectedVersion:1});assert.equal(r.status,201);return {...po,...await r.json()};};
  const approve=async po=>{const r=await send('manager',`/purchase-approvals/${po.approvalId}/decision`,{expectedVersion:2,decision:'APPROVED',reason:'Manager verifies source and monthly budget'});assert.equal(r.status,201);return {...po,...await r.json(),id:po.id};};
  const create=async()=>approve(await submit(await draft()));
  const evidence=async()=>({expectedVersion:3,channel:'EMAIL',reference:`MANUAL-${randomUUID()}`,evidenceUrl:'https://evidence.example.test/supplier-transmission',sentAt:(await db.query('SELECT clock_timestamp() now')).rows[0].now.toISOString()});
  const record=(po,body,key=randomUUID(),actor='warehouse',csrf=actors[actor].csrfToken)=>send(actor,`/purchase-orders/${po.id}/supplier-send`,body,key,csrf);
  const close=async()=>{try{
   assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
   for(const id of orders){const po=(await db.query('SELECT status,version FROM purchase_orders WHERE id=$1',[id])).rows[0];if(po.status==='APPROVED')assert.equal((await send('warehouse',`/purchase-orders/${id}/cancel-approved`,{expectedVersion:po.version,reason:'Safe release of unsent test source'})).status,201);}
   const current=await budget();if(original.allocated!==null&&cents(original.allocated)>=cents(current.used))assert.equal((await send('owner',`/purchase-budgets/${original.period}`,{amount:original.allocated,expectedAmount:current.allocated,reason:'Restore pre-test allocation while retaining sent commitments'},randomUUID(),actors.owner.csrfToken,'PUT')).status,200);
   // SENT sources, approved requests and audit are retained. No supplier cancellation is fabricated for cleanup.
  }finally{await app.close();}};
  return{app,db,base,actors,supplier,product,send,get,budget,draft,submit,approve,create,evidence,record,close};
 }catch(error){await app.close();throw error;}
}

test('UC31 records one manual send with frozen approved content and unchanged budget, then allows real UC32 tracking',async()=>{
 const c=await setup();try{
  const po=await c.create(),body=await c.evidence(),before=await c.budget();
  const stock=(await c.db.query('SELECT * FROM inventories ORDER BY product_id')).rows;
  const ledgers=async()=>(await c.db.query('SELECT (SELECT count(*) FROM cash_transactions) cash,(SELECT count(*) FROM debts) debt,(SELECT count(*) FROM goods_receipts) receipts,(SELECT count(*) FROM stock_movements) movements')).rows[0];
  const originalLedgers=await ledgers();
  await c.db.query("UPDATE products SET name='Renamed catalog display' WHERE id=$1",[c.product]);
  const key=randomUUID(),responses=await Promise.all([c.record(po,body,key),c.record(po,body,key)]);assert.ok(responses.every(r=>r.status===201));
  const results=await Promise.all(responses.map(r=>r.json()));assert.deepEqual(results[0],results[1]);assert.equal(results[0].status,'SENT');assert.equal(results[0].version,4);
  assert.equal(results[0].transmission.mode,'MANUAL_EVIDENCE');assert.equal(results[0].transmission.recordedBy,'demo_warehouse');
  assert.equal(results[0].transmission.lines[0].name,'Supplier send fixture');assert.equal(results[0].transmission.lines[0].unitCost,'120.25');assert.equal(results[0].transmission.total,'240.50');
  assert.equal((await c.budget()).used,before.used,'APPROVED to SENT must not debit a second time');
  assert.equal((await c.record(po,{...body,reference:'Changed send reference'},key)).status,409);assert.equal((await c.record(po,body)).status,409);
  const audit=(await c.db.query("SELECT count(*)::int n FROM audit_logs WHERE action='PROCUREMENT_OPERATION' AND after_json->'payload'->>'action'='RECORD_SUPPLIER_SEND' AND after_json->'result'->>'id'=$1",[po.id])).rows[0].n;assert.equal(audit,1);
  const detail=await(await c.get(`/purchase-orders/${po.id}`)).json();assert.deepEqual(detail.transmission,results[0].transmission);assert.ok(!('operationKey' in detail.transmission));
  const carrier=(await c.db.query("SELECT id FROM carriers WHERE status='ACTIVE' ORDER BY id LIMIT 1")).rows[0].id;
  assert.equal((await c.send('warehouse','/shipments',{shipmentType:'INBOUND',sourceId:po.id,carrierId:carrier,trackingCode:randomUUID()})).status,201);
  assert.equal((await c.send('warehouse',`/purchase-orders/${po.id}/cancel-approved`,{expectedVersion:4,reason:'Cannot use approved-only cancellation on SENT'})).status,409);
  assert.equal((await c.record(po,body,key)).status,201);assert.equal((await c.budget()).used,before.used);
  assert.deepEqual(await ledgers(),originalLedgers);assert.deepEqual((await c.db.query('SELECT * FROM inventories ORDER BY product_id')).rows,stock);
  assert.equal((await c.db.query('SELECT status FROM approval_requests WHERE id=$1',[po.approvalId])).rows[0].status,'APPROVED');
 }finally{await c.close();}
});

test('UC31 supplier record validates scope, CSRF, state, time, proof URL and active source before any SENT transition',async()=>{
 const c=await setup();try{
  const po=await c.draft(),body=await c.evidence();
  assert.equal((await fetch(`${c.base}/purchase-orders/${po.id}/supplier-send`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})).status,401);
  for(const actor of ['manager','owner','user'])assert.equal((await c.record(po,body,randomUUID(),actor)).status,403);
  assert.equal((await c.record(po,body,randomUUID(),'warehouse','invalid')).status,403);assert.equal((await c.record(po,body,'bad-key')).status,400);
  assert.equal((await c.record(po,body)).status,409);
  const submitted=await c.submit(po);assert.equal((await c.record(po,body)).status,409);await c.approve(submitted);
  const valid=await c.evidence();
  for(const changed of [{channel:'FAX'},{reference:'     '},{evidenceUrl:'javascript:alert(1)'},{evidenceUrl:'https://'},{evidenceUrl:'https://test-user:test-only@evidence.example.test/file'},
   {sentAt:'2026-02-30T10:00:00Z'},{sentAt:'2026-12-03T10:00:00'},{sentAt:'2000-01-01T00:00:00Z'},
   {sentAt:new Date(Date.now()+86400000).toISOString()},{status:'SENT'}])assert.equal((await c.record(po,{...valid,...changed})).status,400);
  assert.equal((await c.record(po,{...valid,expectedVersion:2})).status,409);
  await c.db.query("UPDATE suppliers SET status='INACTIVE' WHERE id=$1",[c.supplier]);assert.equal((await c.record(po,valid)).status,409);await c.db.query("UPDATE suppliers SET status='ACTIVE' WHERE id=$1",[c.supplier]);
  await c.db.query("UPDATE products SET status='INACTIVE' WHERE id=$1",[c.product]);assert.equal((await c.record(po,valid)).status,409);await c.db.query("UPDATE products SET status='ACTIVE' WHERE id=$1",[c.product]);
  assert.equal((await c.record(po,valid)).status,201);
 }finally{await c.close();}
});

test('UC31 refuses changed approved prices even when their total is unchanged and refuses unsigned legacy approval markers',async()=>{
 const c=await setup();try{
  const po=await c.create(),body=await c.evidence();
  await c.db.query('UPDATE purchase_order_items SET quantity_ordered=1,unit_cost=240.50 WHERE purchase_order_id=$1',[po.id]);
  assert.equal((await c.record(po,body)).status,409);assert.equal((await c.db.query('SELECT status FROM purchase_orders WHERE id=$1',[po.id])).rows[0].status,'APPROVED');
  const legacy=await c.draft();await c.db.query("UPDATE purchase_orders SET status='APPROVED',version=3,approved_at=now() WHERE id=$1",[legacy.id]);
  assert.equal((await c.record(legacy,await c.evidence())).status,409);
 }finally{await c.close();}
});

test('UC31 manual send rollback leaves approved state/evidence unchanged and same-key retry can complete',async()=>{
 const c=await setup(),state=c.app.get(PurchaseOrderApprovalStateService),original=state.markSent;try{
  const po=await c.create(),body=await c.evidence(),before=await c.budget(),key=randomUUID();
  state.markSent=async function(...args){await original.apply(this,args);throw Error('Injected after SENT update');};
  assert.equal((await c.record(po,body,key)).status,500);
  assert.deepEqual((await c.db.query('SELECT status,version FROM purchase_orders WHERE id=$1',[po.id])).rows[0],{status:'APPROVED',version:3});
  assert.equal((await(await c.get(`/purchase-orders/${po.id}`)).json()).transmission,null);assert.equal((await c.budget()).used,before.used);
  state.markSent=original;assert.equal((await c.record(po,body,key)).status,201);
 }finally{state.markSent=original;await c.close();}
});

test('UC31 serializes different-key send/cancel races and preserves the existing approved-PO tracking contract',async()=>{
 const c=await setup();try{
  const po=await c.create(),body=await c.evidence(),before=await c.budget();
  const carrier=(await c.db.query("SELECT id FROM carriers WHERE status='ACTIVE' ORDER BY id LIMIT 1")).rows[0].id;
  assert.equal((await c.send('warehouse','/shipments',{shipmentType:'INBOUND',sourceId:po.id,carrierId:carrier,trackingCode:randomUUID()})).status,201);
  const records=await Promise.all([c.record(po,body),c.record(po,body)]);assert.deepEqual(records.map(r=>r.status).sort(),[201,409]);
  assert.equal((await c.budget()).used,before.used);
  const other=await c.create(),otherBody=await c.evidence(),committed=await c.budget();
  const raced=await Promise.all([c.record(other,otherBody),c.send('warehouse',`/purchase-orders/${other.id}/cancel-approved`,{expectedVersion:3,reason:'Competing unsent cancellation on the same source'})]);
  assert.deepEqual(raced.map(r=>r.status).sort(),[201,409]);
  const state=(await c.db.query('SELECT status,version FROM purchase_orders WHERE id=$1',[other.id])).rows[0];assert.equal(state.version,4);assert.ok(['SENT','CANCELED'].includes(state.status));
  assert.equal(cents((await c.budget()).used),cents(committed.used)-(state.status==='CANCELED'?24050n:0n));
  const detail=await(await c.get(`/purchase-orders/${other.id}`)).json();assert.equal(detail.transmission!==null,state.status==='SENT');
 }finally{await c.close();}
});
