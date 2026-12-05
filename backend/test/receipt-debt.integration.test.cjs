const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict'),{test}=require('node:test'),{randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core'),{AppModule}=require('../dist/app.module'),{DatabaseService}=require('../dist/database/database.service');
const {ReceiptDebtService}=require('../dist/modules/debts/receipt-debt.service'),{configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');
async function setup(){
 assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED,'true');
 // Propagate startup errors to node:test; Nest's default exits the worker and
 // hides the original error when its logger is disabled. No startup retry.
 const app=await NestFactory.create(AppModule,{logger:false,abortOnError:false});configureHttpApp(app);await listenHttp(app);
 try{const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
  const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`,actors={};
  for(const actor of ['warehouse','accountant','user']){const r=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:`demo_${actor}`,password:'Demo@1234'})});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];actors[actor]={cookie,...await(await fetch(base+'/auth/me',{headers:{cookie}})).json()};}
  const request=(path,body,options={})=>{const a=actors[options.actor??'accountant'];return fetch(base+path,{signal:AbortSignal.timeout(15000),method:body===undefined?'GET':'POST',headers:{cookie:a.cookie,'x-csrf-token':options.csrf??a.csrfToken,'idempotency-key':options.key??randomUUID(),'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});};
  const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,'Receipt debt fixture','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id,category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
  const receipt=async(accepted=3,unitCost='200.55')=>{
   const product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Accepted liability fixture','ACCESSORY',$2,500,'ACTIVE') RETURNING id",[randomUUID(),category])).rows[0].id;
   const po=(await db.query("INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount,approved_at) VALUES ($1,$2,$3,'SENT',$4::numeric*5,now()) RETURNING id",[randomUUID(),supplier,actors.warehouse.user.id,unitCost])).rows[0].id;
   const poItem=(await db.query('INSERT INTO purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_cost) VALUES ($1,$2,5,$3) RETURNING id',[po,product,unitCost])).rows[0].id;
   const r=await request('/goods-receipts',{purchaseOrderId:po,expectedVersion:1,lines:[{purchaseOrderItemId:poItem,received:5,accepted,rejected:1,pending:4-accepted,note:'QC physical source for liability test',vehicles:[]}]},{actor:'warehouse'});assert.equal(r.status,201);const g=await r.json();
   const item=(await db.query('SELECT id FROM goods_receipt_items WHERE goods_receipt_id=$1',[g.id])).rows[0].id;return {id:g.id,po,product,item};
  };
  const read=async g=>{const r=await request(`/goods-receipts/${g.id}/supplier-debt`);assert.equal(r.status,200);return r.json()};
  const input=context=>({expectedSnapshot:context.snapshot,expectedDebtTotal:context.debt?.total??null,reference:'SUPPLIER-DOC-'+randomUUID(),evidenceUrl:'https://evidence.example.test/supplier-invoice',dueAt:null,reason:'Accountant matches accepted goods and supplier document'});
  const confirm=(g,body,options)=>request(`/goods-receipts/${g.id}/supplier-debt`,body,options);
  const qc=(g,expectedPending=1)=>request(`/goods-receipts/${g.id}/qc`,{itemId:g.item,expectedPending,accepted:1,rejected:0,note:'Additional QC accepted before liability adjustment',vehicles:[]},{actor:'warehouse'});
  const count=async g=>(await db.query("SELECT count(*)::int n FROM debts WHERE source_type='GOODS_RECEIPT' AND source_id=$1",[g.id])).rows[0].n;
  const financial=async g=>(await db.query("SELECT d.total_amount,d.paid_amount,d.status,count(p.id)::int payments FROM debts d LEFT JOIN debt_payments p ON p.debt_id=d.id WHERE d.source_type='GOODS_RECEIPT' AND d.source_id=$1 GROUP BY d.id",[g.id])).rows;
  return{app,db,base,actors,supplier,request,receipt,read,input,confirm,qc,count,financial};
 }catch(error){await app.close();throw error;}
}

test('UC40 creates accepted-only receipt debt, pays separately, and increases the same obligation after supplemental QC',async()=>{
 const c=await setup();try{const g=await c.receipt(),context=await c.read(g);assert.equal(context.acceptedValue,'601.65');assert.deepEqual(context.blockers,[]);const body=c.input(context),key=randomUUID();
  const before=(await c.db.query('SELECT * FROM purchase_orders WHERE id=$1',[g.po])).rows[0],stock=(await c.db.query('SELECT * FROM inventories WHERE product_id=$1',[g.product])).rows[0];
  const created=await c.confirm(g,body,{key});assert.equal(created.status,201);const debt=await created.json();assert.equal(debt.totalAmount,'601.65');assert.equal(debt.paidAmount,'0.00');assert.equal(debt.status,'OPEN');assert.equal(await c.count(g),1);
  const repeat=await c.confirm(g,body,{key});assert.equal(repeat.status,201);assert.deepEqual(await repeat.json(),debt);assert.equal((await c.confirm(g,{...body,reference:'CHANGED-REFERENCE'},{key})).status,409);
  assert.deepEqual((await c.db.query('SELECT * FROM inventories WHERE product_id=$1',[g.product])).rows[0],stock);assert.deepEqual((await c.db.query('SELECT * FROM purchase_orders WHERE id=$1',[g.po])).rows[0],before);
  assert.equal((await c.financial(g))[0].payments,0);
  const pay=await c.request(`/debts/${debt.debtId}/payments`,{amount:'200.55',cashAccount:'BANK'});assert.equal(pay.status,201);
  const stale=await c.read(g),staleInput=c.input(stale);assert.equal((await c.qc(g)).status,201);assert.equal((await c.confirm(g,staleInput)).status,409);
  const next=await c.read(g);assert.equal(next.acceptedValue,'802.20');assert.equal(next.debt.paid,'200.55');assert.deepEqual(next.blockers,[]);
  const updated=await c.confirm(g,c.input(next));assert.equal(updated.status,201);assert.equal((await updated.json()).debtId,debt.debtId);
  assert.deepEqual((await c.financial(g))[0],{total_amount:'802.20',paid_amount:'200.55',status:'PARTIALLY_PAID',payments:1});
  assert.ok((await c.read(g)).blockers.includes('ALREADY_RECORDED'));assert.equal((await c.confirm(g,c.input(await c.read(g)))).status,409);
  const source=await(await c.request(`/debts/${debt.debtId}/source`)).json();assert.equal(source.state,'MATCHED');assert.equal(source.source.qc.acceptedValue,'802.20');assert.deepEqual(source.warnings,[]);
  const persisted=await c.read(g);assert.equal(persisted.proof.acceptedValue,'802.20');assert.ok(!JSON.stringify(persisted).includes('operationKey'));assert.ok(!JSON.stringify(persisted).includes('fingerprint'));
 }finally{await c.app.close();}
});

test('UC40 enforces permission, CSRF, proof, stale source/amount and zero-accepted controls before creating any liability',async()=>{
 const c=await setup();try{const g=await c.receipt(),body=c.input(await c.read(g));
  assert.equal((await fetch(c.base+`/goods-receipts/${g.id}/supplier-debt`)).status,401);
  for(const actor of ['user','warehouse']){assert.equal((await c.request(`/goods-receipts/${g.id}/supplier-debt`,undefined,{actor})).status,403);assert.equal((await c.confirm(g,body,{actor})).status,403);}
  assert.equal((await c.confirm(g,body,{csrf:'wrong'})).status,403);
  for(const patch of [{reference:'   '},{evidenceUrl:'http://example.test/proof'},{evidenceUrl:'https://user:secret@example.test/proof'},{dueAt:'bad-time'},{ignoreBudget:true},{expectedDebtTotal:undefined}])assert.equal((await c.confirm(g,{...body,...patch})).status,400);
  assert.equal((await c.confirm(g,body,{key:'bad'})).status,400);
  assert.equal((await c.confirm(g,{...body,expectedSnapshot:'0'.repeat(64)})).status,409);assert.equal((await c.confirm(g,{...body,expectedDebtTotal:'1.00'})).status,409);
  assert.equal((await c.request(`/goods-receipts/${g.id}/supplier-debt?extra=1`)).status,400);assert.equal((await c.request('/goods-receipts/9223372036854775808/supplier-debt')).status,400);
  assert.equal((await c.request('/goods-receipts/9223372036854775807/supplier-debt')).status,404);assert.equal(await c.count(g),0);
  await c.db.query('UPDATE goods_receipt_items SET actual_unit_cost=201 WHERE id=$1',[g.item]);
  try{const changed=await c.read(g);assert.ok(changed.blockers.includes('RECEIPT_REQUIRES_RECONCILIATION'));assert.equal((await c.confirm(g,c.input(changed))).status,409);}finally{await c.db.query('UPDATE goods_receipt_items SET actual_unit_cost=200.55 WHERE id=$1',[g.item]);}
  const zero=await c.receipt(0),context=await c.read(zero);assert.ok(context.blockers.includes('NO_ACCEPTED_VALUE'));assert.equal((await c.confirm(zero,c.input(context))).status,409);
 }finally{await c.app.close();}
});

test('UC40 serializes same/different-key confirmations and does not duplicate debt when QC races with confirmation',async()=>{
 const c=await setup();try{const g=await c.receipt(),body=c.input(await c.read(g)),key=randomUUID();const same=await Promise.all([c.confirm(g,body,{key}),c.confirm(g,body,{key})]);assert.deepEqual(same.map(r=>r.status),[201,201]);assert.deepEqual(await same[0].json(),await same[1].json());assert.equal(await c.count(g),1);
  const other=await c.receipt(),otherBody=c.input(await c.read(other)),competing=await Promise.all([c.confirm(other,otherBody),c.confirm(other,otherBody)]);assert.deepEqual(competing.map(r=>r.status).sort(),[201,409]);assert.equal(await c.count(other),1);
  const raced=await c.receipt(),stale=c.input(await c.read(raced)),race=await Promise.all([c.confirm(raced,stale),c.qc(raced)]);assert.ok([201,409].includes(race[0].status));assert.equal(race[1].status,201);
  const current=await c.read(raced);assert.equal(current.acceptedValue,'802.20');if(!current.blockers.includes('ALREADY_RECORDED'))assert.equal((await c.confirm(raced,c.input(current))).status,201);
  assert.equal(await c.count(raced),1);assert.equal((await c.financial(raced))[0].total_amount,'802.20');assert.equal((await c.financial(raced))[0].payments,0);
 }finally{await c.app.close();}
});

test('UC40 confirmation audit failure rolls back both a new debt and a later increase, allowing same-key safe retry',async()=>{
 const c=await setup(),acquire=c.db.acquireClient.bind(c.db);let fail=false;
 c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(fail&&typeof sql==='string'&&sql.includes('INSERT INTO audit_logs')&&sql.includes('RECEIPT_DEBT_CONFIRMED')){fail=false;throw Error('Injected confirmation audit failure')}return query(sql,...args)};client.release=(...args)=>{client.query=query;client.release=release;release(...args)};return client;};
 try{const g=await c.receipt(),body=c.input(await c.read(g)),key=randomUUID();fail=true;assert.equal((await c.confirm(g,body,{key})).status,500);assert.equal(await c.count(g),0);
  const retry=await c.confirm(g,body,{key});assert.equal(retry.status,201);const debt=await retry.json();assert.equal((await c.qc(g)).status,201);const updated=c.input(await c.read(g)),key2=randomUUID();fail=true;assert.equal((await c.confirm(g,updated,{key:key2})).status,500);assert.equal((await c.financial(g))[0].total_amount,'601.65');
  assert.equal((await c.confirm(g,updated,{key:key2})).status,201);assert.equal((await c.financial(g))[0].total_amount,'802.20');
  assert.equal((await c.db.query("SELECT count(*)::int n FROM audit_logs WHERE action='RECEIPT_DEBT_CONFIRMED' AND entity_id=$1",[debt.debtId])).rows[0].n,2);
 }finally{c.db.acquireClient=acquire;await c.app.close();}
});

test('UC40 refuses overlapping PO debts, duplicate receipt debts and mismatched supplier sources without repairing them on GET',async()=>{
 const c=await setup();try{const g=await c.receipt();
  const legacy=(await c.db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,status) VALUES ('SUPPLIER',$1,'PURCHASE_ORDER',$2,1000,'OPEN') RETURNING id",[c.supplier,g.po])).rows[0].id;
  const context=await c.read(g);assert.ok(context.blockers.includes('EXISTING_PO_DEBT'));assert.equal((await c.confirm(g,c.input(context))).status,409);assert.equal(await c.count(g),0);
  const duplicate=await c.receipt();await c.db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,status) VALUES ('SUPPLIER',$1,'GOODS_RECEIPT',$2,10,'OPEN')",[c.supplier,duplicate.id]);
  await assert.rejects(c.db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,status) VALUES ('SUPPLIER',$1,'GOODS_RECEIPT',$2,20,'OPEN')",[c.supplier,duplicate.id]),error=>error.code==='23505'&&error.constraint==='uq_debt_source');
  // The baseline key includes party_type: a corrupt cross-party source can still exist and must block confirmation.
  const customer=(await c.db.query('SELECT id FROM customers ORDER BY id LIMIT 1')).rows[0].id;
  await c.db.query("INSERT INTO debts(party_type,customer_id,source_type,source_id,total_amount,status) VALUES ('CUSTOMER',$1,'GOODS_RECEIPT',$2,20,'OPEN')",[customer,duplicate.id]);
  const duplicates=await c.read(duplicate);assert.ok(duplicates.blockers.includes('DUPLICATE_RECEIPT_DEBTS'));assert.equal((await c.confirm(duplicate,c.input(duplicates))).status,409);
  const inconsistent=await c.receipt();await c.db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,status) VALUES ('SUPPLIER',$1,'GOODS_RECEIPT',$2,10,'PAID')",[c.supplier,inconsistent.id]);
  const badState=await c.read(inconsistent);assert.ok(badState.blockers.includes('DEBT_REQUIRES_RECONCILIATION'));assert.equal((await c.confirm(inconsistent,c.input(badState))).status,409);
  const wrongSupplier=(await c.db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,'Other source supplier','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id;
  const bad=(await c.db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,status) VALUES ('SUPPLIER',$1,'GOODS_RECEIPT',$2,10,'OPEN') RETURNING id",[wrongSupplier,g.id])).rows[0].id;
  const source=await(await c.request(`/debts/${bad}/source`)).json();assert.equal(source.state,'PARTY_MISMATCH');assert.equal(source.source,null);assert.ok(!JSON.stringify(source).includes('Receipt debt fixture'));
  const counts=(await c.db.query('SELECT count(*)::int debts FROM debts')).rows[0];for(let i=0;i<2;i++)assert.equal((await c.request(`/debts/${legacy}/source`)).status,200);assert.deepEqual((await c.db.query('SELECT count(*)::int debts FROM debts')).rows[0],counts);
 }finally{await c.app.close();}
});

test('UC40/41 payment and increased accepted liability use one lock order; a paid debt reopens without another payment',async()=>{
 const c=await setup();try{const g=await c.receipt(),body=c.input(await c.read(g)),created=await c.confirm(g,body);assert.equal(created.status,201);const debt=await created.json();
  assert.equal((await c.qc(g)).status,201);const next=c.input(await c.read(g)),results=await Promise.all([c.confirm(g,next),c.request(`/debts/${debt.debtId}/payments`,{amount:'601.65',cashAccount:'CASH'})]);assert.deepEqual(results.map(r=>r.status),[201,201]);
  assert.deepEqual((await c.financial(g))[0],{total_amount:'802.20',paid_amount:'601.65',status:'PARTIALLY_PAID',payments:1});
  const paid=await c.receipt(),r=await c.confirm(paid,c.input(await c.read(paid))),d=await r.json();assert.equal((await c.request(`/debts/${d.debtId}/payments`,{amount:'601.65',cashAccount:'BANK'})).status,201);assert.equal((await c.financial(paid))[0].status,'PAID');
  assert.equal((await c.qc(paid)).status,201);const latest=c.input(await c.read(paid)),key=randomUUID();assert.equal((await c.confirm(paid,latest,{key})).status,201);assert.equal((await c.financial(paid))[0].status,'PARTIALLY_PAID');assert.equal((await c.financial(paid))[0].payments,1);
  await assert.rejects(c.app.get(ReceiptDebtService).confirm(paid.id,latest,key,c.actors.warehouse.user.id),error=>error.getStatus()===409);
 }finally{await c.app.close();}
});

test('UC40 source audit compares large monetary totals exactly and UC41 refuses canceled obligations',async()=>{
 const c=await setup();try{const g=await c.receipt(),created=await c.confirm(g,c.input(await c.read(g))),debt=await created.json();
  await c.db.query("UPDATE debts SET status='CANCELED' WHERE id=$1",[debt.debtId]);assert.equal((await c.request(`/debts/${debt.debtId}/payments`,{amount:'1',cashAccount:'BANK'})).status,409);assert.equal((await c.financial(g))[0].payments,0);
  const p=(await c.db.query("INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount) VALUES ($1,$2,$3,'DRAFT',9007199254740993.01) RETURNING id",[randomUUID(),c.supplier,c.actors.warehouse.user.id])).rows[0].id;
  await c.db.query('INSERT INTO purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_cost) VALUES ($1,$2,1,9007199254740993.02)',[p,g.product]);
  const d=(await c.db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,status) VALUES ('SUPPLIER',$1,'PURCHASE_ORDER',$2,10,'OPEN') RETURNING id",[c.supplier,p])).rows[0].id;
  const source=await(await c.request(`/debts/${d}/source`)).json();assert.equal(source.source.orderTotal,'9007199254740993.01');assert.ok(source.warnings.includes('PO_LINE_TOTAL_MISMATCH'));
 }finally{await c.app.close();}
});
