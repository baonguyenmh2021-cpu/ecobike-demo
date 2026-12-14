const {setup:baseSetup}=require('./helpers/receipt-disposition-fixture.cjs');
const assert=require('node:assert/strict'),{test}=require('node:test'),{randomUUID}=require('node:crypto');
const {TransactionService}=require('../dist/database/transaction.service');
async function setup(){
 const c=await baseSetup();try{
  const login=await fetch(c.base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:'demo_accountant',password:'Demo@1234'})});assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];c.actors.accountant={cookie,...await(await fetch(c.base+'/auth/me',{headers:{cookie}})).json()};
  c.fixture=async(accepted=2,rejected=0,pending=0)=>{
   const product=await c.product('ACCESSORY','100.00',0,0),po=await c.po(product,accepted+rejected+pending,'200.00');
   const r=await c.send('/goods-receipts',c.input(po,{received:accepted+rejected+pending,accepted,rejected,pending}));assert.equal(r.status,201);const receipt=await r.json();
   const item=(await c.db.query('SELECT id FROM goods_receipt_items WHERE goods_receipt_id=$1',[receipt.id])).rows[0].id;
   return {product,po:po.id,receipt:receipt.id,item};
  };
  c.read=async f=>{const r=await c.send('/purchase-closures/'+f.po);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);return r.json();};
  c.settle=async f=>{
   const r=await c.send(`/goods-receipts/${f.receipt}/supplier-debt`,undefined,{actor:'accountant'});assert.equal(r.status,200);const source=await r.json();
   const debt=await c.send(`/goods-receipts/${f.receipt}/supplier-debt`,{expectedSnapshot:source.snapshot,expectedDebtTotal:null,reference:'SUPPLIER-INVOICE-'+randomUUID(),evidenceUrl:'https://evidence.example.test/invoice',dueAt:null,reason:'Accountant checks original accepted-only supplier liability'},{actor:'accountant'});assert.equal(debt.status,201);const d=await debt.json();
   const payment=await c.send(`/debts/${d.debtId}/payments`,{amount:d.totalAmount,cashAccount:'BANK'},{actor:'accountant'});assert.equal(payment.status,201);return d;
  };
  c.confirmBody=s=>({expectedVersion:s.po.version,expectedSnapshot:s.snapshot,reference:'CLOSE-DOC-'+randomUUID(),evidenceUrl:'https://evidence.example.test/closing',reason:'Accountant confirms reconciled and fully paid obligations'});
  c.confirm=async(f,body,options={})=>c.send(`/purchase-closures/${f.po}/confirm`,body,{actor:'accountant',...options});
  c.closeBody=s=>({expectedVersion:s.po.version,expectedSnapshot:s.snapshot,confirmationId:s.confirmation.id,reason:'Warehouse closes fully received and reconciled PO'});
  c.close=(f,body,options={})=>c.send(`/purchase-closures/${f.po}/close`,body,options);
  return c;
 }catch(e){await c.app.close();throw e;}
}
test('PO closure requires actual receipt liability and payment proof; accountant confirms, Warehouse closes preserving original budget/stock/financial source',async()=>{
 const c=await setup();try{const f=await c.fixture();assert.ok((await c.read(f)).blockers.includes('LIABILITY_NOT_SETTLED'));await c.settle(f);
  const s=await c.read(f);assert.deepEqual(s.blockers,[]);const before={po:await c.snapshot(f.po),stock:await c.stock(f.product),qc:(await c.db.query('SELECT * FROM goods_receipt_items WHERE id=$1',[f.item])).rows[0],debt:(await c.db.query("SELECT * FROM debts WHERE source_type='GOODS_RECEIPT' AND source_id=$1",[f.receipt])).rows[0]};
  const body=c.confirmBody(s),key=randomUUID(),confirmed=await c.confirm(f,body,{key});assert.equal(confirmed.status,201);assert.deepEqual(await(await c.confirm(f,body,{key})).json(),await confirmed.json());assert.equal((await c.confirm(f,{...body,reference:'CHANGED-REF'},{key})).status,409);
  const ready=await c.read(f),input=c.closeBody(ready),closeKey=randomUUID(),closed=await c.close(f,input,{key:closeKey});assert.equal(closed.status,201);assert.equal((await closed.json()).status,'CLOSED');assert.equal((await c.snapshot(f.po)).version,before.po.version+1);
  assert.deepEqual(await(await c.close(f,input,{key:closeKey})).json(),{id:f.po,status:'CLOSED',version:before.po.version+1,confirmationId:ready.confirmation.id});assert.equal((await c.close(f,{...input,reason:'Changed close reason'},{key:closeKey})).status,409);assert.equal((await c.close(f,input)).status,409);
  const after=await c.snapshot(f.po);assert.deepEqual({...after,status:before.po.status,version:before.po.version},before.po);assert.deepEqual(await c.stock(f.product),before.stock);assert.deepEqual((await c.db.query('SELECT * FROM goods_receipt_items WHERE id=$1',[f.item])).rows[0],before.qc);assert.deepEqual((await c.db.query('SELECT * FROM debts WHERE id=$1',[before.debt.id])).rows[0],before.debt);
  const proof=await c.read(f);assert.equal(proof.po.status,'CLOSED');const debtRead=await c.send(`/goods-receipts/${f.receipt}/supplier-debt`,undefined,{actor:'accountant'});assert.ok(!(await debtRead.json()).blockers.includes('SOURCE_NOT_RECEIVED'));
  assert.equal(Number((await c.db.query("SELECT count(*) n FROM audit_logs WHERE action='PURCHASE_CLOSED' AND entity_id=$1",[f.po])).rows[0].n),1);
 }finally{await c.app.close();}
});
test('PO closure rejects missing authorization, CSRF, malformed input, privileged aliases and stale confirmations',async()=>{
 const c=await setup();try{const f=await c.fixture();await c.settle(f);const s=await c.read(f),body=c.confirmBody(s);
  assert.equal((await fetch(c.base+'/purchase-closures/'+f.po)).status,401);
  for(const actor of ['user','owner','manager'])assert.equal((await c.send('/purchase-closures/'+f.po,undefined,{actor})).status,403);
  assert.equal((await c.confirm(f,body,{actor:'warehouse'})).status,403);assert.equal((await c.confirm(f,body,{csrf:'wrong'})).status,403);
  for(const patch of [{ignoreBudget:true},{reference:' '},{evidenceUrl:'http://example.test'},{evidenceUrl:'https://user:pass@example.test'},{expectedVersion:0},{expectedSnapshot:'wrong'}])assert.equal((await c.confirm(f,{...body,...patch})).status,400);
  assert.equal((await c.confirm(f,body,{key:'bad'})).status,400);assert.equal((await c.send('/purchase-closures/'+f.po+'?extra=1')).status,400);
  assert.equal((await c.confirm(f,{...body,expectedSnapshot:'0'.repeat(64)})).status,409);assert.equal((await c.confirm(f,body)).status,201);
  const ready=await c.read(f),input=c.closeBody(ready);assert.equal((await c.close(f,input,{actor:'accountant'})).status,403);assert.equal((await c.close(f,input,{csrf:'bad'})).status,403);
  await c.db.query('UPDATE purchase_orders SET version=version+1 WHERE id=$1',[f.po]);assert.equal((await c.close(f,input)).status,409);assert.equal((await c.snapshot(f.po)).status,'RECEIVED');
 }finally{await c.app.close();}
});
test('PO closure blocks pending QC, unresolved rejected stock, incomplete receiving, price mismatch and missing original liability proof',async()=>{
 const c=await setup();try{
  for(const [a,r,p,blocker] of [[1,0,1,'PENDING_QC'],[1,1,0,'UNRESOLVED_REJECTED_STOCK']]){const f=await c.fixture(a,r,p);await c.settle(f);const s=await c.read(f);assert.ok(s.blockers.includes(blocker));assert.equal((await c.confirm(f,c.confirmBody(s))).status,409);}
  const f=await c.fixture();await c.settle(f);await c.db.query('UPDATE purchase_orders SET total_amount=total_amount+1 WHERE id=$1',[f.po]);assert.ok((await c.read(f)).blockers.includes('PRICE_RECONCILIATION_REQUIRED'));assert.equal((await c.confirm(f,c.confirmBody(await c.read(f)))).status,409);
  const g=await c.fixture();const d=await c.settle(g);await c.db.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) SELECT user_id,action,entity,entity_id,jsonb_set(after_json::jsonb,'{evidence,acceptedValue}','\"0.00\"'::jsonb) FROM audit_logs WHERE action='RECEIPT_DEBT_CONFIRMED' AND entity_id=$1 ORDER BY id DESC LIMIT 1",[d.debtId]);assert.ok((await c.read(g)).blockers.includes('MISSING_LIABILITY_PROOF'));assert.equal((await c.confirm(g,c.confirmBody(await c.read(g)))).status,409);
  const product=await c.product('ACCESSORY','100.00',0,0),po=await c.po(product,3,'200.00');assert.equal((await c.send('/goods-receipts',c.input(po,{received:2,accepted:2,rejected:0,pending:0}))).status,201);assert.ok((await c.read({po:po.id})).blockers.includes('INCOMPLETE_RECEIPT'));
 }finally{await c.app.close();}
});
test('PO closure rechecks exact current source, refuses fake paid balances and duplicate cash evidence',async()=>{
 const c=await setup();try{const f=await c.fixture();const d=await c.settle(f);assert.equal((await c.confirm(f,c.confirmBody(await c.read(f)))).status,201);const ready=await c.read(f),input=c.closeBody(ready);
  await c.db.query("UPDATE cash_transactions SET status='PENDING' WHERE id=(SELECT cash_transaction_id FROM debt_payments WHERE debt_id=$1 LIMIT 1)",[d.debtId]);const s=await c.read(f);assert.ok(s.blockers.includes('PAYMENT_PROOF_INVALID'));assert.equal((await c.close(f,input)).status,409);
  assert.equal((await c.snapshot(f.po)).status,'RECEIVED');
 }finally{await c.app.close();}
});
test('PO closure rolls back transition when its immutable audit fails, then exact key retries safely',async()=>{
 const c=await setup();try{const f=await c.fixture();await c.settle(f);assert.equal((await c.confirm(f,c.confirmBody(await c.read(f)))).status,201);const s=await c.read(f),input=c.closeBody(s),before=await c.snapshot(f.po),tx=c.app.get(TransactionService),run=tx.run.bind(tx),key=randomUUID();let actual=false;
  tx.run=work=>run(async client=>{const query=client.query.bind(client);client.query=async(...args)=>{if(String(args[0]).includes("'PURCHASE_CLOSED'")){actual=true;throw Error('Injected immutable closure audit failure');}return query(...args);};try{return await work(client);}finally{client.query=query;}});
  try{assert.equal((await c.close(f,input,{key})).status,500);}finally{tx.run=run;}
  assert.equal(actual,true);assert.deepEqual(await c.snapshot(f.po),before);assert.equal(Number((await c.db.query("SELECT count(*) n FROM audit_logs WHERE action='PURCHASE_CLOSED' AND entity_id=$1",[f.po])).rows[0].n),0);assert.equal((await c.close(f,input,{key})).status,201);
 }finally{await c.app.close();}
});
test('PO closure concurrent distinct operations close once without duplicate financial effects',async()=>{
 const c=await setup();try{const f=await c.fixture();await c.settle(f);assert.equal((await c.confirm(f,c.confirmBody(await c.read(f)))).status,201);const s=await c.read(f),input=c.closeBody(s);const results=await Promise.all([c.close(f,input),c.close(f,input)]);assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.equal((await c.snapshot(f.po)).version,s.po.version+1);
 }finally{await c.app.close();}
});
test('PO closure waits for the real PO lock and refuses intervening source drift; missing original confirmation-operation proof stays blocked',async()=>{
 const c=await setup();try{const f=await c.fixture();await c.settle(f);assert.equal((await c.confirm(f,c.confirmBody(await c.read(f)))).status,201);const s=await c.read(f),input=c.closeBody(s),lock=await c.db.acquireClient();let waiting;
  try{await lock.query('BEGIN');const pid=(await lock.query('SELECT pg_backend_pid() pid')).rows[0].pid;await lock.query('SELECT id FROM purchase_orders WHERE id=$1 FOR UPDATE',[f.po]);waiting=c.close(f,input);
   let observed=false;const until=Date.now()+10000;while(Date.now()<until){if((await c.db.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) waiting',[pid])).rows[0].waiting){observed=true;break;}await new Promise(r=>setTimeout(r,20));}assert.equal(observed,true,'The actual HTTP close must wait on the PO row');
   await lock.query('UPDATE purchase_orders SET version=version+1 WHERE id=$1',[f.po]);await lock.query('COMMIT');assert.equal((await waiting).status,409);
  }finally{await lock.query('ROLLBACK');lock.release();if(waiting)await waiting;}
  assert.equal((await c.snapshot(f.po)).status,'RECEIVED');const current=await c.read(f);assert.equal((await c.confirm(f,c.confirmBody(current))).status,201);const ready=await c.read(f);
  await c.db.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) SELECT user_id,action,entity,entity_id,after_json FROM audit_logs WHERE id=$1",[ready.confirmation.id]);const forged=await c.read(f);assert.equal(forged.confirmation.valid,false);assert.equal((await c.close(f,c.closeBody(forged))).status,409);
 }finally{await c.app.close();}
});
test('PO closure accepts all-rejected receipt only after original independently approved physical disposition; no invented zero payable',async()=>{
 const c=await setup();try{const f=await c.fixture(0,2,0);assert.ok((await c.read(f)).blockers.includes('UNRESOLVED_REJECTED_STOCK'));
  const read=await c.send(`/receipt-dispositions/${f.receipt}/items/${f.item}`);assert.equal(read.status,200);const src=await read.json();
  const proposal=await c.send(`/receipt-dispositions/${f.receipt}/proposals`,{itemId:f.item,expectedSnapshot:src.snapshot,kind:'SUPPLIER_RETURN',quantity:2,unitIds:[],reason:'Warehouse verifies rejected unbilled source for return'});assert.equal(proposal.status,201);const p=await proposal.json();
  assert.equal((await c.send(`/receipt-dispositions/${f.receipt}/proposals/${p.id}/decision`,{expectedVersion:p.version,decision:'APPROVED',reason:'Independent Owner approves supplier return of rejected items'},{actor:'owner'})).status,201);
  assert.equal((await c.send(`/receipt-dispositions/${f.receipt}/proposals/${p.id}/execute`,{reference:'ACTUAL-RETURN-REF',evidenceUrl:'https://evidence.example.test/return',reason:'Warehouse records physical rejected supplier return'})).status,201);
  const s=await c.read(f);assert.deepEqual(s.blockers,[]);assert.equal(s.receipts[0].acceptedValue,'0.00');assert.equal(s.receipts[0].debtId,null);
  assert.equal((await c.confirm(f,c.confirmBody(s))).status,201);const ready=await c.read(f);assert.equal(ready.confirmation.valid,true);assert.equal((await c.close(f,c.closeBody(ready))).status,201);assert.equal((await c.stock(f.product)).quantity_on_hand,0);
  assert.equal(Number((await c.db.query("SELECT count(*) n FROM debts WHERE source_type='GOODS_RECEIPT' AND source_id=$1",[f.receipt])).rows[0].n),0);
 }finally{await c.app.close();}
});
test('PO closure blocks malformed immutable liability/confirmation evidence without crashing, exposing raw audit fields or repairing history',async()=>{
 const c=await setup();try{const f=await c.fixture();const d=await c.settle(f);
  await c.db.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) SELECT user_id,action,entity,entity_id,jsonb_set(after_json::jsonb,'{evidence,lines}','[null]'::jsonb) FROM audit_logs WHERE action='RECEIPT_DEBT_CONFIRMED' AND entity_id=$1 ORDER BY id DESC LIMIT 1",[d.debtId]);const s=await c.read(f);assert.ok(s.blockers.includes('MISSING_LIABILITY_PROOF'));assert.equal((await c.confirm(f,c.confirmBody(s))).status,409);
  const g=await c.fixture();await c.settle(g);await c.db.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'PURCHASE_CLOSURE_CONFIRMED','purchase_orders',$2,$3::jsonb)",[c.actors.accountant.user.id,g.po,JSON.stringify({evidence:{unreviewedPrivateField:'not-public'}})]);const before=Number((await c.db.query('SELECT count(*) n FROM audit_logs WHERE entity_id=$1',[g.po])).rows[0].n);const bad=await c.read(g);assert.equal(bad.confirmation.valid,false);assert.equal(bad.confirmation.evidence,null);assert.ok(!JSON.stringify(bad).includes('unreviewedPrivateField'));assert.equal((await c.close(g,c.closeBody(bad))).status,409);assert.equal(Number((await c.db.query('SELECT count(*) n FROM audit_logs WHERE entity_id=$1',[g.po])).rows[0].n),before);
 }finally{await c.app.close();}
});
