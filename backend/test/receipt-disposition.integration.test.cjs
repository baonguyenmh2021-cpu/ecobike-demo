const assert=require('node:assert/strict'),{test}=require('node:test'),{randomUUID}=require('node:crypto');
const {setup}=require('./helpers/receipt-disposition-fixture.cjs');
const {InventoryReceiptService}=require('../dist/modules/inventory/inventory-receipt.service');
async function fixture(c,vehicle=false){
  const product=await c.product(vehicle?'VEHICLE':'ACCESSORY','100.00',0,0),po=await c.po(product,5);
  const vehicles=vehicle?Array.from({length:5},(_,i)=>({frameNumber:`RD-${randomUUID()}`,quality:i===0?'ACCEPTED':i===4?'PENDING':'REJECTED'})):[];
  const response=await c.send('/goods-receipts',c.input(po,{accepted:1,rejected:3,pending:1,vehicles}));assert.equal(response.status,201);const receipt=await response.json();
  const item=(await(await c.send(`/goods-receipts/${receipt.id}`)).json()).items[0];
  const path=`/receipt-dispositions/${receipt.id}`,inspect=()=>c.send(`${path}/items/${item.id}`).then(r=>r.json());
  const source=await inspect();assert.equal(source.remaining,3);assert.deepEqual(source.blockers,[]);
  const input={itemId:item.id,expectedSnapshot:source.snapshot,kind:vehicle?'SUPPLIER_RETURN':'DISPOSAL',quantity:2,unitIds:vehicle?source.units.slice(0,2).map(u=>u.id):[],reason:'Warehouse confirms QC-rejected stock disposition.'};
  const original=async()=>({po:await c.snapshot(po.id),item:(await c.db.query('SELECT * FROM goods_receipt_items WHERE id=$1',[item.id])).rows[0],stock:await c.stock(product),units:(await c.db.query('SELECT * FROM vehicle_units WHERE goods_receipt_item_id=$1 ORDER BY id',[item.id])).rows,debts:(await c.db.query("SELECT * FROM debts WHERE source_type='GOODS_RECEIPT' AND source_id=$1 ORDER BY id",[receipt.id])).rows});
  return {product,po,receipt,item,path,source,input,inspect,original};
}
async function propose(c,f,key=randomUUID()){const r=await c.send(f.path+'/proposals',f.input,{key});assert.equal(r.status,201);return r.json();}
async function approve(c,f,p){const body={expectedVersion:1,decision:'APPROVED',reason:'Independent Owner confirms rejected stock proposal.'};const r=await c.send(`${f.path}/proposals/${p.id}/decision`,body,{actor:'owner'});assert.equal(r.status,201);return body;}
const execution={reference:'TEST-DISPOSITION-DOC',evidenceUrl:'https://evidence.example.test/disposition',reason:'Isolated test execution document, not real delivery.'};
for(const vehicle of [false,true])test(`UC27 ${vehicle?'vehicle return':'accessory disposal'} requires independent decision and actual execution; preserves QC, costs, budget and financial source with idempotent stock ledger`,async()=>{
  const c=await setup();try{
    const f=await fixture(c,vehicle),before=await f.original(),key=randomUUID(),p=await propose(c,f,key);
    const queue=await c.send('/receipt-dispositions',undefined,{actor:'owner'});assert.equal(queue.status,200);assert.equal(queue.headers.get('cache-control'),'private, no-store');assert.ok((await queue.json()).requests.some(r=>r.id===p.id));
    const review=(await(await c.send(`${f.path}/items/${f.item.id}`,undefined,{actor:'owner'})).json()).requests.find(r=>r.id===p.id);assert.equal(review.package.target.unitCost,'200.00');assert.equal(review.package.target.frames.length,vehicle?2:0);assert.ok(review.package.target.sku);assert.ok(review.package.target.receipt);assert.ok(review.package.target.supplier);
    assert.deepEqual(await f.original(),before);assert.equal((await c.send(`${f.path}/proposals/${p.id}/execute`,execution)).status,409);
    await approve(c,f,p);assert.deepEqual(await f.original(),before);
    const path=`${f.path}/proposals/${p.id}/execute`,runKey=randomUUID(),r=await c.send(path,execution,{key:runKey});assert.equal(r.status,201);const result=await r.json();assert.equal(result.status,'EXECUTED');
    const after=await f.original();assert.deepEqual(after.po,before.po);assert.deepEqual(after.item,before.item);assert.deepEqual(after.debts,before.debts);
    assert.equal(after.stock.quantity_on_hand,before.stock.quantity_on_hand-2);assert.equal(after.stock.quarantine_quantity,before.stock.quarantine_quantity-2);assert.equal(after.stock.average_unit_cost,before.stock.average_unit_cost);assert.equal(after.stock.reserved_quantity,before.stock.reserved_quantity);
    const movements=(await c.db.query("SELECT * FROM stock_movements WHERE source_type='RECEIPT_DISPOSITION' AND source_id=$1 ORDER BY id",[f.receipt.id])).rows;assert.equal(movements.reduce((n,m)=>n+m.signed_qty,0),-2);assert.ok(movements.every(m=>m.unit_cost==='200.00'));assert.equal(movements.length,vehicle?2:1);
    if(vehicle){const units=(await c.db.query('SELECT * FROM vehicle_units WHERE goods_receipt_item_id=$1 ORDER BY id',[f.item.id])).rows;assert.equal(units.filter(u=>u.status==='SUPPLIER_RETURNED').length,2);assert.equal(units.filter(u=>u.status==='QC_PENDING').length,1);assert.equal(units.filter(u=>u.status==='AVAILABLE').length,1);assert.ok(units.every(u=>u.actual_cost==='200.00'));
      const response=await c.send(`/reports/inventory/${f.product}?from=2026-12-01&to=2027-01-01`,undefined,{actor:'manager'});assert.equal(response.status,200);const report=await response.json();assert.equal(report.physicalUnits,3);assert.equal(report.serialMatches,true);assert.equal(report.entries[0].ledgerMatches,true);assert.equal(report.units.filter(u=>u.status==='SUPPLIER_RETURNED'&&!u.physical).length,2);
    }
    for(const retryKey of [runKey,randomUUID()]){const retry=await c.send(path,execution,{key:retryKey});assert.equal(retry.status,201);assert.deepEqual(await retry.json(),result);}
    assert.equal((await c.send(path,{...execution,reason:'Different intent must not overwrite original execution.'})).status,409);assert.deepEqual(await f.original(),after);
    assert.equal((await c.db.query("SELECT count(*)::int n FROM audit_logs WHERE action='RECEIPT_DISPOSITION_EXECUTED' AND entity_id=$1",[p.id])).rows[0].n,1);
    const next=await f.inspect();assert.equal(next.remaining,1);assert.deepEqual(next.blockers,[]);
    assert.ok(!(await(await c.send('/receipt-dispositions',undefined,{actor:'owner'})).json()).requests.some(r=>r.id===p.id));
    assert.equal((await c.send(f.path+'/proposals',f.input,{key})).status,201);
  }finally{await c.app.close();}
});
test('UC27 rejects permission/CSRF/invalid quantities or serials and keeps proposal original proof and source unchanged',async()=>{
  const c=await setup();try{const f=await fixture(c),before=await f.original();
    assert.equal((await fetch(c.base+f.path+'/items/'+f.item.id)).status,401);
    for(const actor of ['manager','user','owner'])assert.equal((await c.send(f.path+'/proposals',f.input,{actor})).status,403);
    for(const actor of ['manager','user'])assert.equal((await c.send('/receipt-dispositions',undefined,{actor})).status,403);
    for(const path of ['/receipt-dispositions?page=0','/receipt-dispositions?page=1&page=2','/receipt-dispositions?extra=x'])assert.equal((await c.send(path)).status,400);
    assert.equal((await c.send(f.path+'/proposals',f.input,{csrf:'wrong'})).status,403);
    for(const body of [{...f.input,quantity:0},{...f.input,quantity:4},{...f.input,unitIds:['1']},{...f.input,expectedSnapshot:'0'.repeat(64)},{...f.input,force:true}])assert.ok([400,409].includes((await c.send(f.path+'/proposals',body)).status));
    const p=await propose(c,f);assert.equal((await c.send(f.path+'/proposals',f.input)).status,409);
    assert.equal((await c.send(`${f.path}/proposals/${p.id}/decision`,{expectedVersion:1,decision:'APPROVED',reason:'Warehouse cannot decide its own proposal.'})).status,403);
    assert.equal((await c.send(`${f.path}/proposals/${p.id}/execute`,{...execution,evidenceUrl:'https://user:password@example.test'})).status,400);
    assert.deepEqual(await f.original(),before);
  }finally{await c.app.close();}
});
test('UC27 stale source cannot approve or execute; independent Owner can reject original-proven stale proposal without changing inventory',async()=>{
  const c=await setup();try{const f=await fixture(c),p=await propose(c,f);await c.db.query('UPDATE inventories SET version=version+1 WHERE product_id=$1',[f.product]);const before=await f.original();
    const path=`${f.path}/proposals/${p.id}/decision`,input={expectedVersion:1,decision:'APPROVED',reason:'Owner rechecks the original frozen source.'};
    assert.equal((await c.send(path,input,{actor:'owner'})).status,409);assert.equal((await c.send(path,{...input,decision:'REJECTED'},{actor:'owner'})).status,201);assert.deepEqual(await f.original(),before);
    const current=await f.inspect(),p2=await propose(c,{...f,input:{...f.input,expectedSnapshot:current.snapshot}});await approve(c,f,p2);await c.db.query('UPDATE inventories SET version=version+1 WHERE product_id=$1',[f.product]);assert.equal((await c.send(`${f.path}/proposals/${p2.id}/execute`,execution)).status,409);
    const approved=(await c.db.query('SELECT * FROM approval_requests WHERE id=$1',[p2.id])).rows[0],stock=await f.original(),withdraw={expectedVersion:1,reason:'Owner stops the stale unexecuted authorization for a fresh proposal.'},withdrawPath=`${f.path}/proposals/${p2.id}/supersede`,withdrawKey=randomUUID();
    assert.equal((await c.send(withdrawPath,withdraw)).status,403);
    for(const key of [withdrawKey,withdrawKey,randomUUID()])assert.equal((await c.send(withdrawPath,withdraw,{actor:'owner',key})).status,201);
    assert.deepEqual((await c.db.query('SELECT * FROM approval_requests WHERE id=$1',[p2.id])).rows[0],approved);assert.deepEqual(await f.original(),stock);
    assert.equal((await c.send(`${f.path}/proposals/${p2.id}/execute`,execution)).status,409);
    const refreshed=await f.inspect();await propose(c,{...f,input:{...f.input,expectedSnapshot:refreshed.snapshot}});
  }finally{await c.app.close();}
});
test('UC27 competing independent decisions execute once; inventory/audit failures roll all stock and serial effects back',async()=>{
  const c=await setup();try{const f=await fixture(c,true),p=await propose(c,f),decision={expectedVersion:1,decision:'APPROVED',reason:'Independent Owner concurrency validation.'};
    const results=await Promise.all([c.send(`${f.path}/proposals/${p.id}/decision`,decision,{actor:'owner'}),c.send(`${f.path}/proposals/${p.id}/decision`,decision,{actor:'owner'})]);assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
    const before=await f.original(),inventory=c.app.get(InventoryReceiptService),original=inventory.removeRejected;
    inventory.removeRejected=async function(...args){await original.apply(this,args);throw Error('Injected after real movement writes');};
    const path=`${f.path}/proposals/${p.id}/execute`,key=randomUUID();try{assert.equal((await c.send(path,execution,{key})).status,500);}finally{inventory.removeRejected=original;}
    assert.deepEqual(await f.original(),before);assert.equal((await c.db.query("SELECT count(*)::int n FROM stock_movements WHERE source_type='RECEIPT_DISPOSITION' AND source_id=$1",[f.receipt.id])).rows[0].n,0);
    const runs=await Promise.all([c.send(path,execution,{key}),c.send(path,execution)]);assert.deepEqual(runs.map(r=>r.status),[201,201]);assert.equal((await c.db.query("SELECT count(*)::int n FROM audit_logs WHERE action='RECEIPT_DISPOSITION_EXECUTED' AND entity_id=$1",[p.id])).rows[0].n,1);
    assert.equal((await c.send(`${f.path}/proposals/${p.id}/supersede`,{expectedVersion:1,reason:'Cannot withdraw an already executed source.'},{actor:'owner'})).status,409);
  }finally{await c.app.close();}
});

test('UC27 refuses unproved/mutated proposal headers and legacy liabilities covering rejected stock',async()=>{
  const c=await setup();try{
    const f=await fixture(c),p=await propose(c,f),before=await f.original();
    await c.db.query('UPDATE approval_requests SET requested_version=2 WHERE id=$1',[p.id]);
    assert.equal((await c.send(`${f.path}/proposals/${p.id}/decision`,{expectedVersion:2,decision:'APPROVED',reason:'Changed header must not bypass original proof.'},{actor:'owner'})).status,409);
    assert.deepEqual(await f.original(),before);
    const other=await fixture(c);await c.db.query("INSERT INTO debts(party_type,supplier_id,total_amount,paid_amount,status,source_type,source_id) VALUES('SUPPLIER',$1,500,0,'OPEN','PURCHASE_ORDER',$2)",[c.supplier,other.po.id]);
    const inspection=await other.inspect();assert.ok(inspection.blockers.includes('LIABILITY_RECONCILIATION_REQUIRED'));assert.equal((await c.send(other.path+'/proposals',{...other.input,expectedSnapshot:inspection.snapshot})).status,409);
  }finally{await c.app.close();}
});

test('UC27 actual warehouse proposer promoted to Owner still cannot independently approve their own original request',async()=>{
  const c=await setup();try{
    const f=await fixture(c),username=`rd_self_${randomUUID().slice(0,8)}`;
    assert.equal((await c.db.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
    const user=(await c.db.query("INSERT INTO users(username,email,password_hash,role_id,status,verified_at,email_verified_at) SELECT $1,$2,password_hash,role_id,'ACTIVE',now(),now() FROM users WHERE username='demo_warehouse' RETURNING id",[username,`${username}@example.test`])).rows[0].id;
    await c.db.query("INSERT INTO employees(user_id,employee_code,department,status) VALUES($1,$2,'TEST','ACTIVE')",[user,username]);
    async function login(){const r=await fetch(c.base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:username,password:'Demo@1234'})});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];c.actors.own={cookie,...await(await fetch(c.base+'/auth/me',{headers:{cookie}})).json()};}
    await login();const response=await c.send(f.path+'/proposals',f.input,{actor:'own'});assert.equal(response.status,201);const p=await response.json();
    await c.db.query("UPDATE users SET role_id=(SELECT role_id FROM users WHERE username='demo_owner') WHERE id=$1",[user]);await login();
    assert.equal((await c.send(`${f.path}/proposals/${p.id}/decision`,{expectedVersion:1,decision:'APPROVED',reason:'Self approval must remain forbidden after role change.'},{actor:'own'})).status,403);
    assert.equal((await c.db.query('SELECT status FROM approval_requests WHERE id=$1',[p.id])).rows[0].status,'SUBMITTED');
    await approve(c,f,p);assert.equal((await c.send(`${f.path}/proposals/${p.id}/supersede`,{expectedVersion:1,reason:'Original proposer cannot stop their own authorization.'},{actor:'own'})).status,403);
  }finally{await c.app.close();}
});

test('UC27 Owner withdrawal and Warehouse physical execution serialize to exactly one final effect',async()=>{
  const c=await setup();try{
    const f=await fixture(c,true),p=await propose(c,f);await approve(c,f,p);const before=await f.original();
    const [executed,withdrawn]=await Promise.all([c.send(`${f.path}/proposals/${p.id}/execute`,execution),c.send(`${f.path}/proposals/${p.id}/supersede`,{expectedVersion:1,reason:'Independent Owner withdraws before physical execution.'},{actor:'owner'})]);
    assert.deepEqual([executed.status,withdrawn.status].sort(),[201,409]);
    const actions=(await c.db.query("SELECT action FROM audit_logs WHERE entity='approval_requests' AND entity_id=$1 AND action IN ('RECEIPT_DISPOSITION_EXECUTED','RECEIPT_DISPOSITION_SUPERSEDED')",[p.id])).rows;assert.equal(actions.length,1);
    const after=await f.original();assert.equal(after.stock.quantity_on_hand,before.stock.quantity_on_hand-(executed.status===201?2:0));assert.equal(after.stock.quarantine_quantity,before.stock.quarantine_quantity-(executed.status===201?2:0));assert.deepEqual(after.item,before.item);assert.deepEqual(after.po,before.po);
  }finally{await c.app.close();}
});
