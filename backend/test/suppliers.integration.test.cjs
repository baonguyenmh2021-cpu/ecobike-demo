const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');const assert=require('node:assert/strict'),{test}=require('node:test'),{randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core'),{AppModule}=require('../dist/app.module'),{DatabaseService}=require('../dist/database/database.service'),{configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');
async function setup(){
 assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED,'true');
 const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);try{const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
 const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`,actors={};for(const name of ['manager','warehouse','accountant','user']){const r=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:'demo_'+name,password:'Demo@1234'})});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];actors[name]={cookie,...await(await fetch(base+'/auth/me',{headers:{cookie}})).json()};}
 const request=(path,body,options={})=>{const a=actors[options.actor??'manager'];return fetch(base+path,{method:options.method??(body===undefined?'GET':'POST'),headers:{cookie:a.cookie,'content-type':'application/json','idempotency-key':options.key??randomUUID(),'x-csrf-token':options.csrf??a.csrfToken},...(body===undefined?{}:{body:JSON.stringify(body)})});};
 const fields=()=>({code:'SUP-'+randomUUID(),name:'Supplier integration fixture',status:'ACTIVE'});
 const create=async()=>{const body=fields(),r=await request('/suppliers',body);assert.equal(r.status,201);return r.json()};
 const update=(s,patch={},options={})=>request('/suppliers/'+s.id,{code:s.code,name:s.name,status:s.status,expectedRevision:s.revision,reason:'Manager verifies supplier information',...patch},{method:'PATCH',...options});
 return {app,db,base,actors,request,fields,create,update};}catch(error){await app.close();throw error;}
}
test('UC47 creates, revises, deactivates and reactivates a supplier with immutable audit and actor/payload retry safety',async()=>{
 const c=await setup();try{const body=c.fields(),key=randomUUID(),r=await c.request('/suppliers',body,{key});assert.equal(r.status,201);const s=await r.json();assert.match(s.revision,/^[a-f0-9]{64}$/);const replay=await c.request('/suppliers',body,{key});assert.equal(replay.status,201);assert.deepEqual(await replay.json(),s);assert.equal((await c.request('/suppliers',{...body,name:'Different retry'},{key})).status,409);
 const first=await c.update(s,{status:'INACTIVE'});assert.equal(first.status,200);const inactive=await first.json();assert.notEqual(inactive.revision,s.revision);assert.equal((await c.update(s,{name:'Stale overwrite'})).status,409);
 const second=await c.update(inactive,{status:'ACTIVE'});assert.equal(second.status,200);const active=await second.json();assert.notEqual(active.revision,s.revision);assert.equal((await c.update(s,{name:'ABA stale overwrite'})).status,409);
 const current=await(await c.request('/suppliers/'+s.id)).json();assert.deepEqual(current,active);assert.equal((await c.update(active)).status,409);
 const log=(await c.db.query("SELECT before_json,after_json FROM audit_logs WHERE action='SUPPLIER_OPERATION' AND entity_id=$1 ORDER BY id",[s.id])).rows;assert.equal(log.length,3);assert.equal(log[1].before_json.status,'ACTIVE');assert.equal(log[1].after_json.result.status,'INACTIVE');
 assert.ok(!JSON.stringify(current).includes('operationKey'));assert.equal((await c.request('/suppliers/'+s.id,undefined,{method:'DELETE'})).status,404);
 }finally{await c.app.close();}
});
test('UC47 validates permissions, CSRF, duplicates, strict fields and literal search, with exact pagination totals',async()=>{
 const c=await setup();try{const s=await c.create(),body=c.fields();assert.equal((await fetch(c.base+'/suppliers')).status,401);
 for(const actor of ['user','warehouse','accountant']){assert.equal((await c.request('/suppliers',undefined,{actor})).status,403);assert.equal((await c.request('/suppliers',body,{actor})).status,403);}
 assert.equal((await c.request('/suppliers',body,{csrf:'bad'})).status,403);
 for(const patch of [{code:' '},{name:' '},{status:'DELETED'},{email:'not-a-baseline-field'}])assert.equal((await c.request('/suppliers',{...body,...patch})).status,400);
 assert.equal((await c.request('/suppliers',body,{key:'bad'})).status,400);assert.equal((await c.request('/suppliers',{...body,code:s.code})).status,409);
 const other=await c.create();assert.equal((await c.update(other,{code:s.code})).status,409);
 const token='LITERAL_%_'+randomUUID(),literal=await c.request('/suppliers',{...c.fields(),name:token});assert.equal(literal.status,201);
 const list=await(await c.request('/suppliers?q='+encodeURIComponent(token))).json();assert.equal(list.total,1);assert.equal(list.suppliers[0].name,token);
 const page=await(await c.request('/suppliers?q='+encodeURIComponent(token)+'&page=999999')).json();assert.equal(page.total,1);assert.deepEqual(page.suppliers,[]);
 for(const path of ['/suppliers?page=0','/suppliers?page=1&page=2','/suppliers?status=BAD','/suppliers?extra=1','/suppliers/9223372036854775808','/suppliers/'+s.id+'/history?kind=bad'])assert.equal((await c.request(path)).status,400);
 assert.equal((await c.request('/suppliers/9223372036854775807')).status,404);
 }finally{await c.app.close();}
});
test('UC47 competing creates/edits serialize and preserve the referenced PO, debt and inbound transport',async()=>{
 const c=await setup();try{const body=c.fields(),creates=await Promise.all([c.request('/suppliers',body),c.request('/suppliers',body)]);assert.deepEqual(creates.map(r=>r.status).sort(),[201,409]);const s=await creates.find(r=>r.status===201).json();
 const po=(await c.db.query("INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount) VALUES ($1,$2,$3,'DRAFT',100.55) RETURNING *",[randomUUID(),s.id,c.actors.warehouse.user.id])).rows[0];
 const debt=(await c.db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,status) VALUES ('SUPPLIER',$1,'PURCHASE_ORDER',$2,100.55,'OPEN') RETURNING *",[s.id,po.id])).rows[0];
 const carrier=(await c.db.query("SELECT id FROM carriers WHERE status='ACTIVE' ORDER BY id LIMIT 1")).rows[0].id;
 const shipment=(await c.db.query("INSERT INTO shipments(shipment_type,purchase_order_id,carrier_id,tracking_code,status) VALUES ('INBOUND',$1,$2,$3,'PENDING') RETURNING *",[po.id,carrier,randomUUID()])).rows[0];
 const edits=await Promise.all([c.update(s,{status:'INACTIVE'}),c.update(s,{name:'Concurrent new name'})]);assert.deepEqual(edits.map(r=>r.status).sort(),[200,409]);
 let saved=await(await c.request('/suppliers/'+s.id)).json();if(saved.status!=='INACTIVE'){const disabled=await c.update(saved,{status:'INACTIVE'});assert.equal(disabled.status,200);saved=await disabled.json();}
 assert.deepEqual((await c.db.query('SELECT * FROM purchase_orders WHERE id=$1',[po.id])).rows[0],po);assert.deepEqual((await c.db.query('SELECT * FROM debts WHERE id=$1',[debt.id])).rows[0],debt);assert.deepEqual((await c.db.query('SELECT * FROM shipments WHERE id=$1',[shipment.id])).rows[0],shipment);
 for(const [kind,source] of [['orders',po],['debts',debt],['shipments',shipment]]){const history=await c.request(`/suppliers/${s.id}/history?kind=${kind}`);assert.equal(history.status,200);const data=await history.json();assert.equal(data.total,1);assert.equal(data.rows[0].id,source.id);const empty=await(await c.request(`/suppliers/${s.id}/history?kind=${kind}&page=999999`)).json();assert.equal(empty.total,1);assert.deepEqual(empty.rows,[]);}
 const options=await(await c.request('/purchase-orders/options?supplierQuery='+encodeURIComponent(s.code),undefined,{actor:'warehouse'})).json();assert.ok(!options.suppliers.some(row=>row.id===s.id));
 assert.equal((await c.request('/purchase-orders',{supplierId:s.id,lines:[{productId:'2',quantity:1,unitCost:'1.00'}]},{actor:'warehouse'})).status,409);
 const restored=await c.update(saved,{status:'ACTIVE'});assert.equal(restored.status,200);const opts=await(await c.request('/purchase-orders/options?supplierQuery='+encodeURIComponent(s.code),undefined,{actor:'warehouse'})).json();assert.ok(opts.suppliers.some(row=>row.id===s.id));
 }finally{await c.app.close();}
});
test('UC47 audit failure rolls back supplier insertion or revision and same-key retry remains safe',async()=>{
 const c=await setup(),acquire=c.db.acquireClient.bind(c.db);let fail=false;c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(fail&&typeof sql==='string'&&sql.includes('INSERT INTO audit_logs')&&sql.includes('SUPPLIER_OPERATION')){fail=false;throw Error('Injected supplier audit failure')}return query(sql,...args)};client.release=(...args)=>{client.query=query;client.release=release;release(...args)};return client};
 try{const body=c.fields(),key=randomUUID();fail=true;assert.equal((await c.request('/suppliers',body,{key})).status,500);assert.equal((await c.db.query('SELECT count(*)::int n FROM suppliers WHERE code=$1',[body.code])).rows[0].n,0);const retry=await c.request('/suppliers',body,{key});assert.equal(retry.status,201);const s=await retry.json();
 const updateKey=randomUUID();fail=true;assert.equal((await c.update(s,{status:'INACTIVE'},{key:updateKey})).status,500);assert.deepEqual(await(await c.request('/suppliers/'+s.id)).json(),s);assert.equal((await c.update(s,{status:'INACTIVE'},{key:updateKey})).status,200);
 }finally{c.db.acquireClient=acquire;await c.app.close();}
});
