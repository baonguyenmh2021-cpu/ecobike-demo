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
 const actors={};for(const name of ['warehouse','manager','owner','user']){
  const r=await fetch(`${base}/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:`demo_${name}`,password:'Demo@1234'})});assert.equal(r.status,200);
  const cookie=r.headers.get('set-cookie').split(';')[0],me=await(await fetch(`${base}/auth/me`,{headers:{cookie}})).json();actors[name]={cookie,...me};
 }
 const send=(actor,path,method='GET',body,key=randomUUID(),csrf=actors[actor].csrfToken)=>fetch(base+path,{method,headers:{cookie:actors[actor].cookie,'x-csrf-token':csrf,'idempotency-key':key,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const prefix=`APP-${randomUUID()}`,supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,$1,'ACTIVE') RETURNING id",[prefix])).rows[0].id;
 const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
 const product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Approval fixture','ACCESSORY',$2,100,'ACTIVE') RETURNING id",[prefix,category])).rows[0].id;
 const period=(await db.query("SELECT to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') period")).rows[0].period;
 const budget=async(p=period)=>{const r=await send('owner',`/purchase-budgets/${p}`);assert.equal(r.status,200);return r.json();};
 const configure=async(amount,p=period,key=randomUUID())=>{const current=await budget(p);return send('owner',`/purchase-budgets/${p}`,'PUT',{amount,expectedAmount:current.allocated,reason:'Explicit test monthly budget allocation'},key);};
 const before=await budget();assert.notEqual(before.state,'INVALID');
 const configured=await configure(money(cents(before.used)+30000000000n));assert.equal(configured.status,200,JSON.stringify(await configured.clone().json()));
 const orders=[];
 const create=async(amount='100.25')=>{
  const r=await send('warehouse','/purchase-orders','POST',{supplierId:supplier,lines:[{productId:product,quantity:1,unitCost:amount}]});assert.equal(r.status,201);const po=await r.json();orders.push(po.id);
  const submitted=await send('warehouse',`/purchase-orders/${po.id}/submit`,'POST',{expectedVersion:1});assert.equal(submitted.status,201);return {...po,...await submitted.json()};
 };
 const decide=(po,actor='manager',decision='APPROVED',key=randomUUID(),extra={})=>send(actor,`${actor==='owner'?'/large-purchase-approvals':'/purchase-approvals'}/${po.approvalId}/decision`,'POST',{expectedVersion:2,decision,reason:'Reviewed supplier quotation and purchase need',...extra},key);
 const close=async()=>{try{
  assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
  for(const id of orders){const po=(await db.query('SELECT status,version FROM purchase_orders WHERE id=$1',[id])).rows[0];if(po.status==='APPROVED'){const r=await send('warehouse',`/purchase-orders/${id}/cancel-approved`,'POST',{expectedVersion:po.version,reason:'Test fixture release after verification'});assert.equal(r.status,201);}}
  const now=await budget();if(before.allocated!==null&&cents(before.allocated)>=cents(now.used))assert.equal((await configure(before.allocated)).status,200);
  // Preserve final immutable requests/audits and their canceled source PO fixtures. No trigger is disabled.
 }finally{await app.close();}};
 return{app,db,base,actors,send,product,supplier,period,budget,configure,create,decide,close,orders};
 }catch(error){await app.close();throw error;}
}

test('UC50/58 permissions, exact decisions, replay, immutable final request and no SENT/cash/stock changes',async()=>{
 const c=await setup();try{
  const {send,create,decide,db}=c,small=await create(),large=await create('50000000.01');
  const sideEffects=async()=>({inventory:(await db.query('SELECT * FROM inventories ORDER BY product_id')).rows,
   ledgers:(await db.query('SELECT (SELECT count(*) FROM stock_movements) stock,(SELECT count(*) FROM debts) debt,(SELECT count(*) FROM cash_transactions) cash,(SELECT count(*) FROM goods_receipts) receipts')).rows[0]});
  const originalLedgers=await sideEffects();
  assert.equal((await fetch(c.base+'/purchase-approvals')).status,401);
  for(const actor of ['warehouse','user','owner'])assert.equal((await send(actor,'/purchase-approvals')).status,403);
  assert.equal((await send('manager','/large-purchase-approvals')).status,403);
  assert.equal((await send('manager',`/purchase-approvals/${large.approvalId}`)).status,403);
  assert.equal((await send('owner',`/large-purchase-approvals/${small.approvalId}`)).status,403);
  const details=await(await send('manager',`/purchase-approvals/${small.approvalId}`)).json();assert.equal(details.budget.period,c.period);assert.equal(details.order.total,'100.25');
  const payload={expectedVersion:2,decision:'APPROVED',reason:'Reviewed procurement'};
  assert.equal((await send('manager',`/purchase-approvals/${small.approvalId}/decision`,'POST',payload,randomUUID(),'invalid')).status,403);
  assert.equal((await send('manager',`/purchase-approvals/${small.approvalId}/decision`,'POST',{...payload,reason:'     '})).status,400);
  assert.equal((await send('manager',`/purchase-approvals/${small.approvalId}/decision`,'POST',{...payload,bypassBudget:true})).status,400);
  const before=await c.budget(),key=randomUUID(),responses=await Promise.all([decide(small,'manager','APPROVED',key),decide(small,'manager','APPROVED',key)]);
  assert.ok(responses.every(r=>r.status===201));const result=await Promise.all(responses.map(r=>r.json()));assert.deepEqual(result[0],result[1]);
  assert.equal((await decide(small,'manager','REJECTED',key)).status,409);assert.equal((await decide(small)).status,409);
  const po=(await db.query('SELECT status,version,approved_at FROM purchase_orders WHERE id=$1',[small.id])).rows[0];assert.equal(po.status,'APPROVED');assert.equal(po.version,3);assert.ok(po.approved_at);
  assert.equal(cents((await c.budget()).used)-cents(before.used),10025n);
  await assert.rejects(db.query("UPDATE approval_requests SET reason='changed' WHERE id=$1",[small.approvalId]),/immutable/);
  const owner=await decide(large,'owner');assert.equal(owner.status,201);assert.equal((await owner.json()).status,'APPROVED');
  for(const id of [small.id,large.id])assert.equal((await db.query("SELECT count(*)::int n FROM cash_transactions WHERE source_type='PURCHASE_ORDER' AND source_id=$1",[id])).rows[0].n,0);
  const rejected=await create();assert.equal((await decide(rejected,'manager','REJECTED')).status,201);
  assert.equal((await db.query('SELECT approved_at FROM purchase_orders WHERE id=$1',[rejected.id])).rows[0].approved_at,null);
  const race=await create(),raceResponses=await Promise.all([decide(race,'manager','APPROVED'),decide(race,'manager','REJECTED')]);
  assert.deepEqual(raceResponses.map(r=>r.status).sort(),[201,409]);
  assert.deepEqual(await sideEffects(),originalLedgers,'Approval/rejection must not post inventory, receipt, debt or cash');
  for(const query of ['page=0','status=OTHER','page=1&page=2','extra=1'])assert.equal((await send('manager','/purchase-approvals?'+query)).status,400);
 }finally{await c.close();}
});

test('UC50 forbids creator/requester self-approval, stale versions, expired requests and changed snapshots',async()=>{
 const c=await setup();try{
  const {db,create,decide,actors}=c;
  for(const kind of ['creator','requester','version','expired','snapshot','total']){
   const po=await create();
   if(kind==='creator')await db.query('UPDATE purchase_orders SET created_by=$2 WHERE id=$1',[po.id,actors.manager.user.id]);
   if(kind==='requester')await db.query('UPDATE approval_requests SET requested_by=$2 WHERE id=$1',[po.approvalId,actors.manager.user.id]);
   if(kind==='version')await db.query('UPDATE purchase_orders SET version=version+1 WHERE id=$1',[po.id]);
   if(kind==='expired')await db.query("UPDATE approval_requests SET expires_at=now()-interval '1 second' WHERE id=$1",[po.approvalId]);
   if(kind==='snapshot')await db.query('UPDATE purchase_order_items SET unit_cost=unit_cost+1 WHERE purchase_order_id=$1',[po.id]);
   if(kind==='total')await db.query('UPDATE purchase_orders SET total_amount=total_amount+1 WHERE id=$1',[po.id]);
   assert.equal((await decide(po)).status,['creator','requester'].includes(kind)?403:409);
   assert.equal((await db.query('SELECT status FROM purchase_orders WHERE id=$1',[po.id])).rows[0].status,'SUBMITTED');
  }
 }finally{await c.close();}
});

test('UC50 and UC58 share one locked monthly budget, prevent overspend and reject missing/invalid settings without rejection',async()=>{
 const c=await setup();let saved;try{
  const a=await c.create('40000000.00'),b=await c.create('60000000.00');const prior=await c.budget();
  assert.equal((await c.configure(money(cents(prior.used)+6000000000n))).status,200);
  const responses=await Promise.all([c.decide(a),c.decide(b,'owner')]);assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
  const loser=responses[0].status===409?a:b;const denied=await responses.find(r=>r.status===409).json();assert.equal(denied.code,'PURCHASE_BUDGET_EXCEEDED');
  assert.equal((await c.db.query('SELECT status FROM approval_requests WHERE id=$1',[loser.approvalId])).rows[0].status,'SUBMITTED');
  const current=await c.budget();assert.ok(cents(current.used)<=cents(current.allocated));
  const lowered=await c.configure(money(cents(current.used)-1n));assert.equal(lowered.status,409);assert.equal((await lowered.json()).code,'PURCHASE_BUDGET_BELOW_COMMITTED');
  saved=(await c.db.query('SELECT setting_value FROM system_settings WHERE setting_key=$1',[`PO_MONTHLY_BUDGET:${c.period}`])).rows[0].setting_value;
  await c.db.query('DELETE FROM system_settings WHERE setting_key=$1',[`PO_MONTHLY_BUDGET:${c.period}`]);
  const missing=await c.decide(loser,loser===b?'owner':'manager');assert.equal(missing.status,422);assert.equal((await missing.json()).code,'PURCHASE_BUDGET_MISSING');
  await c.db.query('INSERT INTO system_settings(setting_key,setting_value) VALUES ($1,$2)',[`PO_MONTHLY_BUDGET:${c.period}`,'invalid']);
  const invalid=await c.decide(loser,loser===b?'owner':'manager');assert.equal(invalid.status,422);assert.equal((await invalid.json()).code,'PURCHASE_BUDGET_INVALID');
  const repaired=await c.send('owner',`/purchase-budgets/${c.period}`,'PUT',{amount:saved,expectedAmount:'INVALID',reason:'Repair deliberately malformed test budget configuration'});
  assert.equal(repaired.status,200);assert.equal((await repaired.json()).state,'CONFIGURED');saved=undefined;
 }finally{if(saved!==undefined)await c.db.query('INSERT INTO system_settings(setting_key,setting_value) VALUES ($1,$2) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value',[`PO_MONTHLY_BUDGET:${c.period}`,saved]);await c.close();}
});

test('UC50 approval and budget commitment roll back together on an injected source update failure',async()=>{
 const c=await setup(),state=c.app.get(PurchaseOrderApprovalStateService),original=state.applyDecision;try{
  const po=await c.create(),before=await c.budget();state.applyDecision=async function(...args){await original.apply(this,args);throw Error('Injected after PO update');};
  const key=randomUUID();assert.equal((await c.decide(po,'manager','APPROVED',key)).status,500);
  assert.equal((await c.db.query('SELECT status,version FROM purchase_orders WHERE id=$1',[po.id])).rows[0].version,2);
  assert.equal((await c.db.query('SELECT status FROM approval_requests WHERE id=$1',[po.approvalId])).rows[0].status,'SUBMITTED');assert.equal((await c.budget()).used,before.used);
  state.applyDecision=original;assert.equal((await c.decide(po,'manager','APPROVED',key)).status,201);
 }finally{state.applyDecision=original;await c.close();}
});

test('UC31 safe cancellation releases a commitment once and blocks partial, sent or financially linked PO',async()=>{
 const c=await setup();try{
  const po=await c.create('100.00');assert.equal((await c.decide(po)).status,201);const committed=await c.budget();
  const cancel=(key=randomUUID())=>c.send('warehouse',`/purchase-orders/${po.id}/cancel-approved`,'POST',{expectedVersion:3,reason:'Supplier cancellation before transmission'},key);
  await c.db.query('UPDATE purchase_order_items SET quantity_received=1 WHERE purchase_order_id=$1',[po.id]);assert.equal((await cancel()).status,409);
  await c.db.query('UPDATE purchase_order_items SET quantity_received=0 WHERE purchase_order_id=$1',[po.id]);
  await c.db.query("UPDATE purchase_orders SET status='SENT' WHERE id=$1",[po.id]);assert.equal((await cancel()).status,409);assert.equal((await c.budget()).used,committed.used);
  await c.db.query("UPDATE purchase_orders SET status='APPROVED' WHERE id=$1",[po.id]);
  const debt=(await c.db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,status) VALUES ('SUPPLIER',$1,'PURCHASE_ORDER',$2,100,'OPEN') RETURNING id",[c.supplier,po.id])).rows[0].id;
  try{assert.equal((await cancel()).status,409);}finally{await c.db.query('DELETE FROM debts WHERE id=$1',[debt]);}
  const key=randomUUID();assert.equal((await cancel(key)).status,201);assert.equal((await cancel(key)).status,201);
  assert.equal(cents(committed.used)-cents((await c.budget()).used),10000n);assert.equal((await cancel()).status,409);
 }finally{await c.close();}
});

test('Monthly budget honors Vietnam boundaries, committed statuses, configuration RBAC/version and audit',async()=>{
 const c=await setup(),period='2059-02',ids=[];try{
  assert.equal((await c.send('manager',`/purchase-budgets/${period}`)).status,403);
  const before=await c.budget(period),originalUsed=cents(before.used);
  for(const [status,at] of [['APPROVED','2059-01-31T17:00:00Z'],['SENT','2059-02-15T00:00:00Z'],['PARTIALLY_RECEIVED','2059-02-15T00:00:00Z'],['RECEIVED','2059-02-15T00:00:00Z'],['CLOSED','2059-02-15T00:00:00Z'],['DRAFT','2059-02-15T00:00:00Z'],['SUBMITTED','2059-02-15T00:00:00Z'],['REJECTED','2059-02-15T00:00:00Z'],['APPROVED','2059-02-28T17:00:00Z'],['APPROVED','2059-01-31T16:59:59Z']]){
   const id=(await c.db.query('INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount,approved_at) VALUES ($1,$2,$3,$4,10,$5) RETURNING id',[randomUUID(),c.supplier,c.actors.warehouse.user.id,status,at])).rows[0].id;ids.push(id);
  }
  assert.equal(cents((await c.budget(period)).used)-originalUsed,5000n);
  const key=randomUUID(),response=await c.configure(money(originalUsed+30000000000n),period,key);assert.equal(response.status,200);
  const data=await response.json();assert.equal(data.timeZone,'Asia/Ho_Chi_Minh');assert.equal(cents(data.remaining),cents(data.allocated)-cents(data.used));
  const stale=await c.send('owner',`/purchase-budgets/${period}`,'PUT',{amount:'400000000.00',expectedAmount:null,reason:'Stale budget update'});assert.equal(stale.status,409);
  assert.equal((await c.db.query("SELECT count(*)::int n FROM audit_logs WHERE action='PURCHASE_BUDGET_CONFIGURED' AND after_json->>'operationKey'=$1",[`PO_BUDGET:${key}`])).rows[0].n,1);
  assert.equal((await c.send('owner','/purchase-budgets/2059-13')).status,400);
 }finally{await c.db.query('DELETE FROM purchase_orders WHERE id=ANY($1::bigint[])',[ids]);await c.close();}
});

test('Budget reconfiguration and approval serialize on the same monthly row without underfunding or lost updates',async()=>{
 const c=await setup();try{
  const po=await c.create('40000000.00'),initial=await c.budget();
  assert.equal((await c.configure(money(cents(initial.used)+4000000000n))).status,200);
  const current=await c.budget(),body={amount:initial.used,expectedAmount:current.allocated,reason:'Competing explicit budget cap change'};
  const [decision,configuration]=await Promise.all([c.decide(po),c.send('owner',`/purchase-budgets/${c.period}`,'PUT',body)]);
  assert.ok((decision.status===201&&configuration.status===409)||(decision.status===409&&configuration.status===200));
  const after=await c.budget();assert.ok(cents(after.used)<=cents(after.allocated));
  const replayBody={amount:money(cents(after.used)+30000000000n),expectedAmount:after.allocated,reason:'Audited retry-safe budget restoration'},key=randomUUID();
  const replay=await Promise.all([c.send('owner',`/purchase-budgets/${c.period}`,'PUT',replayBody,key),c.send('owner',`/purchase-budgets/${c.period}`,'PUT',replayBody,key)]);
  assert.ok(replay.every(r=>r.status===200));assert.deepEqual(await replay[0].json(),await replay[1].json());
  assert.equal((await c.send('owner',`/purchase-budgets/${c.period}`,'PUT',{...replayBody,reason:'Changed payload on existing operation key'},key)).status,409);
 }finally{await c.close();}
});
