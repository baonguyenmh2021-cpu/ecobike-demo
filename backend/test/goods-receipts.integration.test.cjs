const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict');const {test}=require('node:test');const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');const {AppModule}=require('../dist/app.module');const {DatabaseService}=require('../dist/database/database.service');
const {InventoryReceiptService}=require('../dist/modules/inventory/inventory-receipt.service');const {configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');
const cents=value=>{const[w,f='']=value.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'));};
const money=n=>`${n/100n}.${(n%100n).toString().padStart(2,'0')}`;
async function setup(){
 assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED,'true');
 const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);
 try{const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
  const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`,actors={};
  for(const actor of ['warehouse','manager','owner','user']){const r=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:`demo_${actor}`,password:'Demo@1234'})});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];actors[actor]={cookie,...await(await fetch(base+'/auth/me',{headers:{cookie}})).json()};}
  const send=(path,body,options={})=>{const actor=options.actor??'warehouse';return fetch(base+path,{method:body===undefined?'GET':'POST',headers:{cookie:actors[actor].cookie,'content-type':'application/json','x-csrf-token':options.csrf??actors[actor].csrfToken,'idempotency-key':options.key??randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});};
  const prefix=`RECEIPT-${randomUUID()}`,category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
  const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,$1,'ACTIVE') RETURNING id",[prefix])).rows[0].id;
  const product=async(kind='ACCESSORY',cost='100.00',onHand=10,quarantine=2)=>{
   const row=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,vehicle_type_id,list_price,status) VALUES ($1,'Receipt isolation fixture',$2::text,$3,CASE WHEN $2::text='VEHICLE' THEN (SELECT id FROM vehicle_types ORDER BY id LIMIT 1) ELSE NULL END,500,'ACTIVE') RETURNING id",[randomUUID(),kind,category])).rows[0];
   await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost) VALUES ($1,$2,$3,$4,$5)',[row.id,onHand,onHand?1:0,quarantine,cost]);return row.id;
  };
  const po=async(productId,quantity=8,cost='200.00',status='SENT')=>{
   const row=(await db.query(`INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount,approved_at) VALUES ($1,$2,$3,$4,$5::numeric*$6,now()) RETURNING id,version`,[randomUUID(),supplier,actors.warehouse.user.id,status,cost,quantity])).rows[0];
   const line=(await db.query('INSERT INTO purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_cost) VALUES ($1,$2,$3,$4) RETURNING id',[row.id,productId,quantity,cost])).rows[0];return {...row,lineId:line.id};
  };
  const input=(p,overrides={})=>({purchaseOrderId:p.id,expectedVersion:p.version,lines:[{purchaseOrderItemId:p.lineId,received:5,accepted:3,rejected:1,pending:1,note:'Isolated QC counts confirmed',vehicles:[],...overrides}]});
  const stock=async p=>(await db.query('SELECT * FROM inventories WHERE product_id=$1',[p])).rows[0];
  const count=async id=>(await db.query('SELECT count(*)::int AS n FROM goods_receipts WHERE purchase_order_id=$1',[id])).rows[0].n;
  const snapshot=async id=>(await db.query('SELECT * FROM purchase_orders WHERE id=$1',[id])).rows[0];
  return{app,db,send,product,po,input,stock,count,snapshot,actors,base,supplier};
 }catch(error){await app.close();throw error;}
}

test('UC27 partial mixed-QC receipt values only accepted stock and atomically preserves the PO budget commitment',async()=>{
 const c=await setup();try{const product=await c.product(),po=await c.po(product),source=await c.snapshot(po.id),body=c.input(po),key=randomUUID();
  const budget=await(await c.send('/purchase-budgets/current',undefined,{actor:'owner'})).json();
  const r=await c.send('/goods-receipts',body,{key});assert.equal(r.status,201);const result=await r.json();assert.equal(result.status,'PARTIALLY_RECEIVED');assert.equal(result.version,2);assert.equal(result.qcStatus,'PARTIAL');
  const stock=await c.stock(product);assert.equal(stock.quantity_on_hand,15);assert.equal(stock.quarantine_quantity,4);assert.equal(stock.reserved_quantity,1);assert.equal(stock.average_unit_cost,'127.27');assert.equal(stock.quantity_on_hand-stock.quarantine_quantity-stock.reserved_quantity,10);
  const changed=await c.snapshot(po.id);assert.equal(changed.total_amount,source.total_amount);assert.deepEqual(changed.approved_at,source.approved_at);assert.equal((await(await c.send('/purchase-budgets/current',undefined,{actor:'owner'})).json()).used,budget.used);
  assert.equal((await c.db.query('SELECT quantity_received FROM purchase_order_items WHERE id=$1',[po.lineId])).rows[0].quantity_received,5);
  const movements=(await c.db.query("SELECT signed_qty,unit_cost,source_line_id FROM stock_movements WHERE source_type='GOODS_RECEIPT' AND source_id=$1",[result.id])).rows;assert.equal(movements.length,1);assert.equal(movements[0].signed_qty,5);assert.equal(movements[0].unit_cost,'200.00');
  const replay=await c.send('/goods-receipts',body,{key});assert.equal(replay.status,201);assert.deepEqual(await replay.json(),result);assert.equal(await c.count(po.id),1);
  assert.equal((await c.send('/goods-receipts',c.input(po,{note:'Different payload on retry'}),{key})).status,409);
  const inspection=await c.send(`/purchase-orders/${po.id}/receipts`);assert.equal(inspection.status,200);const data=await inspection.json();assert.equal(data.lines[0].remaining,'3');assert.equal(data.receipts[0].accepted,'3');
  const detail=await(await c.send(`/goods-receipts/${result.id}`)).json();assert.equal(detail.items[0].pending,1);assert.equal(detail.items[0].vehicleCount,0);
  const last=await c.send('/goods-receipts',{...c.input({...po,version:2},{received:3,accepted:0,rejected:1,pending:2})});assert.equal(last.status,201);assert.equal((await last.json()).status,'RECEIVED');assert.equal((await c.stock(product)).average_unit_cost,'127.27');
  assert.equal((await c.send('/goods-receipts',c.input({...po,version:3},{received:1,accepted:1,rejected:0,pending:0}))).status,409);
  assert.equal((await c.db.query("SELECT count(*)::int n FROM debts WHERE source_type='PURCHASE_ORDER' AND source_id=$1",[po.id])).rows[0].n,0);
 }finally{await c.app.close();}
});

test('UC27 vehicle serials and per-unit QC agree with physical, available and quarantined inventory',async()=>{
 const c=await setup();try{const product=await c.product('VEHICLE',null,0,0),po=await c.po(product,3,'500.25'),vehicles=['ACCEPTED','REJECTED','PENDING'].map(quality=>({frameNumber:randomUUID(),motorNumber:randomUUID(),batterySerial:randomUUID(),quality}));
  const r=await c.send('/goods-receipts',c.input(po,{received:3,accepted:1,rejected:1,pending:1,vehicles}));assert.equal(r.status,201);const receipt=await r.json();assert.equal(receipt.status,'RECEIVED');
  const units=(await c.db.query('SELECT status,actual_cost FROM vehicle_units WHERE product_id=$1 ORDER BY id',[product])).rows;assert.deepEqual(units.map(v=>v.status),['AVAILABLE','UNSELLABLE','QC_PENDING']);assert.ok(units.every(v=>v.actual_cost==='500.25'));
  const stock=await c.stock(product);assert.equal(stock.quantity_on_hand,3);assert.equal(stock.quarantine_quantity,2);assert.equal(stock.average_unit_cost,'500.25');
  assert.equal((await c.db.query("SELECT sum(signed_qty)::int n,count(*)::int c FROM stock_movements WHERE source_type='GOODS_RECEIPT' AND source_id=$1",[receipt.id])).rows[0].n,3);
  assert.equal((await(await c.send(`/goods-receipts/${receipt.id}`)).json()).items[0].vehicleCount,3);
 }finally{await c.app.close();}
});

test('UC27 enforces session, RBAC, CSRF, input, source state and remaining quantity before writes',async()=>{
 const c=await setup();try{const product=await c.product(),po=await c.po(product),body=c.input(po),before=await c.stock(product);
  assert.equal((await fetch(c.base+`/purchase-orders/${po.id}/receipts`)).status,401);
  for(const actor of ['user','manager']){assert.equal((await c.send(`/purchase-orders/${po.id}/receipts`,undefined,{actor})).status,403);assert.equal((await c.send('/goods-receipts',body,{actor})).status,403);}
  assert.equal((await c.send('/goods-receipts',body,{csrf:'wrong'})).status,403);
  for(const patch of [{received:9,accepted:7},{pending:0},{accepted:-1},{received:1.5},{note:'   '},{vehicles:[{frameNumber:'NOT-AN-ACCESSORY',quality:'ACCEPTED'}]}])assert.ok([400,409].includes((await c.send('/goods-receipts',c.input(po,patch))).status));
  assert.equal((await c.send('/goods-receipts',body,{key:'bad'})).status,400);
  assert.equal((await c.send('/goods-receipts',{...body,lines:[...body.lines,...body.lines]})).status,400);
  assert.equal((await c.send('/goods-receipts',{...body,ignoreRules:true})).status,400);
  assert.equal((await c.send('/goods-receipts',{...body,expectedVersion:2})).status,409);
  const foreign=await c.po(product);assert.equal((await c.send('/goods-receipts',c.input(po,{purchaseOrderItemId:foreign.lineId}))).status,409);
  const approved=await c.po(product,8,'200','APPROVED');assert.equal((await c.send('/goods-receipts',c.input(approved))).status,409);
  for(const path of [`/purchase-orders/${po.id}/receipts?page=0`,`/purchase-orders/${po.id}/receipts?page=1&page=2`,`/purchase-orders/${po.id}/receipts?extra=x`,`/goods-receipts/9223372036854775808`])assert.equal((await c.send(path)).status,400);
  assert.equal((await c.send('/purchase-orders/9223372036854775807/receipts')).status,404);
  assert.equal(await c.count(po.id),0);assert.deepEqual(await c.stock(product),before);
 }finally{await c.app.close();}
});

test('UC27 serializes same-key retries and different-key competing receipts without over-receiving',async()=>{
 const c=await setup();try{const product=await c.product(),po=await c.po(product,5),body=c.input(po),key=randomUUID();
  const same=await Promise.all([c.send('/goods-receipts',body,{key}),c.send('/goods-receipts',body,{key})]);assert.deepEqual(same.map(r=>r.status),[201,201]);assert.deepEqual(await same[0].json(),await same[1].json());assert.equal(await c.count(po.id),1);
  const other=await c.po(product,5),competing=await Promise.all([c.send('/goods-receipts',c.input(other)),c.send('/goods-receipts',c.input(other))]);assert.deepEqual(competing.map(r=>r.status).sort(),[201,409]);assert.equal(await c.count(other.id),1);
  assert.equal((await c.stock(product)).quantity_on_hand,20);
 }finally{await c.app.close();}
});

test('UC27 rolls back receipt, units, stock, movements, notifications, PO and audit on a failure after inventory writes',async()=>{
 const c=await setup();const inventory=c.app.get(InventoryReceiptService),receive=inventory.receive.bind(inventory);
 try{const product=await c.product(),po=await c.po(product),before=await c.stock(product),source=await c.snapshot(po.id),key=randomUUID(),body=c.input(po);
  inventory.receive=async(...args)=>{await receive(...args);throw Error('Injected after stock write');};assert.equal((await c.send('/goods-receipts',body,{key})).status,500);
  assert.equal(await c.count(po.id),0);assert.deepEqual(await c.stock(product),before);assert.deepEqual(await c.snapshot(po.id),source);
  assert.equal((await c.db.query('SELECT count(*)::int n FROM stock_movements WHERE product_id=$1',[product])).rows[0].n,0);
  assert.equal((await c.db.query("SELECT count(*)::int n FROM audit_logs WHERE action='GOODS_RECEIPT_OPERATION' AND after_json->>'operationKey'=$1",[`UC27:${key}`])).rows[0].n,0);
  inventory.receive=receive;assert.equal((await c.send('/goods-receipts',body,{key})).status,201);
 }finally{inventory.receive=receive;await c.app.close();}
});

test('UC27 duplicate frame or motor rolls back the entire batch, and readonly paging never mutates domain state',async()=>{
 const c=await setup();try{const product=await c.product('VEHICLE',null,0,0),po=await c.po(product,2,'1'),frame=randomUUID(),before=await c.stock(product);
  const body=c.input(po,{received:2,accepted:2,rejected:0,pending:0,vehicles:[{frameNumber:frame,quality:'ACCEPTED'},{frameNumber:frame,quality:'ACCEPTED'}]});
  assert.equal((await c.send('/goods-receipts',body)).status,409);assert.equal(await c.count(po.id),0);assert.deepEqual(await c.stock(product),before);
  body.lines[0].vehicles[1].frameNumber=randomUUID();body.lines[0].vehicles.forEach(v=>v.motorNumber='SAME-MOTOR-'+frame);assert.equal((await c.send('/goods-receipts',body)).status,409);assert.deepEqual(await c.stock(product),before);
  body.lines[0].vehicles[1].motorNumber=randomUUID();const r=await c.send('/goods-receipts',body);assert.equal(r.status,201);const result=await r.json();
  const after=await c.stock(product),source=await c.snapshot(po.id),audits=(await c.db.query('SELECT count(*)::int n FROM audit_logs')).rows[0].n;
  for(let i=0;i<2;i++){const list=await(await c.send(`/purchase-orders/${po.id}/receipts?page=999999`)).json();assert.equal(list.total,1);assert.deepEqual(list.receipts,[]);const detail=await(await c.send(`/goods-receipts/${result.id}?page=999999`)).json();assert.equal(detail.total,1);assert.deepEqual(detail.items,[]);}
  assert.deepEqual(await c.stock(product),after);assert.deepEqual(await c.snapshot(po.id),source);assert.equal((await c.db.query('SELECT count(*)::int n FROM audit_logs')).rows[0].n,audits);
 }finally{await c.app.close();}
});

test('UC27 supplemental QC releases and values accepted accessories once without changing physical receipt or the PO',async()=>{
 const c=await setup();try{const product=await c.product(),po=await c.po(product),created=await c.send('/goods-receipts',c.input(po)),receipt=await created.json();assert.equal(created.status,201);
  const detail=await(await c.send(`/goods-receipts/${receipt.id}`)).json(),item=detail.items[0],source=await c.snapshot(po.id),physical=await c.stock(product);
  const body={itemId:item.id,expectedPending:1,accepted:1,rejected:0,note:'QC accepted after additional inspection',vehicles:[]},key=randomUUID();
  const r=await c.send(`/goods-receipts/${receipt.id}/qc`,body,{key});assert.equal(r.status,201);const result=await r.json();assert.equal(result.pending,0);assert.equal(result.qcStatus,'COMPLETED');assert.equal(result.accepted,4);
  const stock=await c.stock(product);assert.equal(stock.quantity_on_hand,physical.quantity_on_hand);assert.equal(stock.quarantine_quantity,3);assert.equal(stock.reserved_quantity,1);assert.equal(stock.average_unit_cost,'133.33');assert.deepEqual(await c.snapshot(po.id),source);
  const replay=await c.send(`/goods-receipts/${receipt.id}/qc`,body,{key});assert.equal(replay.status,201);assert.deepEqual(await replay.json(),result);assert.deepEqual(await c.stock(product),stock);
  assert.equal((await c.send(`/goods-receipts/${receipt.id}/qc`,{...body,note:'Changed retry body'},{key})).status,409);
  assert.equal((await c.send(`/goods-receipts/${receipt.id}/qc`,body)).status,409);
  assert.equal((await c.db.query("SELECT count(*)::int n,sum(signed_qty)::int qty FROM stock_movements WHERE product_id=$1",[product])).rows[0].qty,5);
  const audit=(await c.db.query("SELECT before_json,after_json FROM audit_logs WHERE action='GOODS_RECEIPT_OPERATION' AND after_json->>'operationKey'=$1",[`UC27:${key}`])).rows;assert.equal(audit.length,1);assert.equal(audit[0].before_json.pending,1);assert.equal(audit[0].after_json.result.pending,0);
 }finally{await c.app.close();}
});

test('UC27 supplemental vehicle QC validates serial ownership, state, scope, CSRF and competing results',async()=>{
 const c=await setup();try{const product=await c.product('VEHICLE',null,0,0),po=await c.po(product,2,'50'),created=await c.send('/goods-receipts',c.input(po,{received:2,accepted:0,rejected:0,pending:2,vehicles:[{frameNumber:randomUUID(),quality:'PENDING'},{frameNumber:randomUUID(),quality:'PENDING'}]}));assert.equal(created.status,201);const receipt=await created.json();
  const item=(await(await c.send(`/goods-receipts/${receipt.id}`)).json()).items[0],units=await(await c.send(`/goods-receipts/${receipt.id}/items/${item.id}/units`)).json();assert.equal(units.total,2);assert.ok(units.units.every(v=>v.status==='QC_PENDING'));
  const body={itemId:item.id,expectedPending:2,accepted:1,rejected:1,note:'One vehicle accepted and one rejected after QC',vehicles:[{id:units.units[0].id,quality:'ACCEPTED'},{id:units.units[1].id,quality:'REJECTED'}]};
  for(const actor of ['user','manager'])assert.equal((await c.send(`/goods-receipts/${receipt.id}/qc`,body,{actor})).status,403);
  assert.equal((await c.send(`/goods-receipts/${receipt.id}/qc`,body,{csrf:'wrong'})).status,403);
  assert.equal((await c.send(`/goods-receipts/${receipt.id}/qc`,{...body,vehicles:[body.vehicles[0],body.vehicles[0]]})).status,409);
  assert.equal((await c.send(`/goods-receipts/${receipt.id}/qc`,{...body,vehicles:[{...body.vehicles[0],id:'9223372036854775807'},body.vehicles[1]]})).status,409);
  assert.equal((await c.send(`/goods-receipts/${receipt.id}/qc`,{...body,expectedPending:1})).status,400);
  const race=await Promise.all([c.send(`/goods-receipts/${receipt.id}/qc`,body),c.send(`/goods-receipts/${receipt.id}/qc`,body)]);assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
  const stock=await c.stock(product);assert.equal(stock.quantity_on_hand,2);assert.equal(stock.quarantine_quantity,1);assert.equal(stock.average_unit_cost,'50.00');
  const final=await(await c.send(`/goods-receipts/${receipt.id}/items/${item.id}/units`)).json();assert.deepEqual(final.units.map(v=>v.status),['AVAILABLE','UNSELLABLE']);
  assert.equal((await c.send(`/goods-receipts/${receipt.id}/items/9223372036854775807/units`)).status,404);
 }finally{await c.app.close();}
});

test('UC27 supplemental QC failure rolls back inventory, serials, classification and audit; rejected-only QC never changes average cost',async()=>{
 const c=await setup();const inventory=c.app.get(InventoryReceiptService),resolve=inventory.resolveQc.bind(inventory);
 try{const product=await c.product(),po=await c.po(product),created=await c.send('/goods-receipts',c.input(po,{received:5,accepted:0,rejected:0,pending:5})),receipt=await created.json();assert.equal(created.status,201);
  const before=await c.stock(product),detail=await(await c.send(`/goods-receipts/${receipt.id}`)).json(),item=detail.items[0],key=randomUUID(),body={itemId:item.id,expectedPending:5,accepted:2,rejected:1,note:'QC partial resolution with remaining pending',vehicles:[]};
  inventory.resolveQc=async(...args)=>{await resolve(...args);throw Error('Injected after QC release');};assert.equal((await c.send(`/goods-receipts/${receipt.id}/qc`,body,{key})).status,500);assert.deepEqual(await c.stock(product),before);assert.deepEqual(await(await c.send(`/goods-receipts/${receipt.id}`)).json(),detail);
  inventory.resolveQc=resolve;const retry=await c.send(`/goods-receipts/${receipt.id}/qc`,body,{key});assert.equal(retry.status,201);assert.equal((await retry.json()).pending,2);
  const accepted=await c.stock(product);assert.equal(accepted.average_unit_cost,'120.00');assert.equal(accepted.quantity_on_hand,15);assert.equal(accepted.quarantine_quantity,5);
  const rejected=await c.send(`/goods-receipts/${receipt.id}/qc`,{...body,expectedPending:2,accepted:0,rejected:2});assert.equal(rejected.status,201);assert.equal((await rejected.json()).qcStatus,'COMPLETED');
  assert.equal((await c.stock(product)).average_unit_cost,accepted.average_unit_cost);assert.equal((await c.stock(product)).quarantine_quantity,5);
 }finally{inventory.resolveQc=resolve;await c.app.close();}
});

test('UC27 refuses changed sent line quantities/prices even if the approved total remains equal',async()=>{
 const c=await setup();let original;try{
  const product=await c.product(),budget=await(await c.send('/purchase-budgets/current',undefined,{actor:'owner'})).json();
  original=budget;
  const configured=await fetch(c.base+`/purchase-budgets/${budget.period}`,{method:'PUT',headers:{cookie:c.actors.owner.cookie,'content-type':'application/json','x-csrf-token':c.actors.owner.csrfToken,'idempotency-key':randomUUID()},body:JSON.stringify({amount:money(cents(budget.used)+30000000000n),expectedAmount:budget.allocated,reason:'Explicit isolated frozen source test allocation'})});assert.equal(configured.status,200);
  const created=await c.send('/purchase-orders',{supplierId:c.supplier,lines:[{productId:product,quantity:8,unitCost:'200.00'}]});assert.equal(created.status,201);const po=await created.json();
  const submitted=await c.send(`/purchase-orders/${po.id}/submit`,{expectedVersion:1});assert.equal(submitted.status,201);const request=await submitted.json();
  assert.equal((await c.send(`/purchase-approvals/${request.approvalId}/decision`,{expectedVersion:2,decision:'APPROVED',reason:'Manager checks source and budget'},{actor:'manager'})).status,201);
  assert.equal((await c.send(`/purchase-orders/${po.id}/supplier-send`,{expectedVersion:3,channel:'IN_PERSON',reference:'UC27-FROZEN-'+randomUUID(),evidenceUrl:'https://evidence.example.test/uc27-source',sentAt:(await c.db.query('SELECT clock_timestamp() now')).rows[0].now.toISOString()})).status,201);
  const line=(await c.db.query('SELECT id FROM purchase_order_items WHERE purchase_order_id=$1',[po.id])).rows[0];
  await c.db.query('UPDATE purchase_order_items SET quantity_ordered=4,unit_cost=400 WHERE id=$1',[line.id]);
  try{assert.equal((await c.send('/goods-receipts',c.input({...po,version:4,lineId:line.id},{received:2,accepted:2,rejected:0,pending:0}))).status,409);assert.equal(await c.count(po.id),0);}
  finally{await c.db.query('UPDATE purchase_order_items SET quantity_ordered=8,unit_cost=200 WHERE id=$1',[line.id]);}
  assert.equal((await c.send('/goods-receipts',c.input({...po,version:4,lineId:line.id},{received:2,accepted:2,rejected:0,pending:0}))).status,201);
 }finally{try{if(original?.allocated!==null&&original){const current=await(await c.send(`/purchase-budgets/${original.period}`,undefined,{actor:'owner'})).json();if(cents(original.allocated)>=cents(current.used))assert.equal((await fetch(c.base+`/purchase-budgets/${original.period}`,{method:'PUT',headers:{cookie:c.actors.owner.cookie,'content-type':'application/json','x-csrf-token':c.actors.owner.csrfToken,'idempotency-key':randomUUID()},body:JSON.stringify({amount:original.allocated,expectedAmount:current.allocated,reason:'Restore allocation while retaining receipt commitment'})})).status,200);}}finally{await c.app.close();}}
});
