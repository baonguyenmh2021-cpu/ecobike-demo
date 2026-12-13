const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {setupWorkflowContext}=require('./helpers/workflow-fixture.cjs');
const {ProcurementService}=require('../dist/modules/procurement/procurement.service');

async function setup(){
  const f=await setupWorkflowContext(['warehouse','sales']);
  try{
    const client=await f.db.acquireClient(),name=`edit_${randomUUID().replaceAll('-','').slice(0,12)}`;
    try{
      assert.equal((await client.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
      await client.query('BEGIN');
      const user=(await client.query(`INSERT INTO users(username,email,password_hash,role_id,status,verified_at,email_verified_at)
        SELECT $1,$2,password_hash,role_id,'ACTIVE',now(),now() FROM users WHERE username='demo_warehouse' RETURNING id`,[name,`${name}@example.test`])).rows[0];
      assert.ok(user);await client.query("INSERT INTO employees(user_id,employee_code,department,status) VALUES($1,$2,'TEST','ACTIVE')",[user.id,`ED-${randomUUID()}`]);
      await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
    f.actors.warehouse=await f.loginAs(name);
    const supplier=(await f.db.query("INSERT INTO suppliers(code,name,status) VALUES($1,'Draft edit supplier','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id;
    const prod=await f.createAccessoryProduct({quantity:2,price:'500.00',cost:'100.00'});
    const added=await f.createAccessoryProduct({quantity:3,price:'600.00',cost:'200.00'});
    const response=await f.request('/purchase-orders',{supplierId:supplier,lines:[{productId:prod.id,quantity:2,unitCost:'100.25'}]},{actor:'warehouse'});
    assert.equal(response.status,201);const order=await response.json();
    const body={supplierId:supplier,expectedVersion:1,reason:'Update confirmed draft quantities and cost',lines:[{productId:prod.id,quantity:3,unitCost:'123.45'}]};
    const path=`/purchase-orders/${order.id}/draft`;
    const edit=(data=body,options={})=>f.request(path,data,{actor:'warehouse',method:'PATCH',...options});
    const snapshot=async()=>({
      po:(await f.db.query('SELECT supplier_id,created_by,status,version,total_amount,approved_at FROM purchase_orders WHERE id=$1',[order.id])).rows[0],
      lines:(await f.db.query('SELECT id,product_id,quantity_ordered,quantity_received,unit_cost FROM purchase_order_items WHERE purchase_order_id=$1 ORDER BY purchase_order_items.id',[order.id])).rows,
      stock:(await f.db.query('SELECT product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost,version FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY inventories.product_id',[[prod.id,added.id]])).rows,
      effects:(await f.db.query(`SELECT
        (SELECT count(*)::int FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1) AS approvals,
        (SELECT count(*)::int FROM debts WHERE source_type='PURCHASE_ORDER' AND source_id=$1) AS debts,
        (SELECT count(*)::int FROM cash_transactions WHERE source_type='PURCHASE_ORDER' AND source_id=$1) AS cash,
        (SELECT count(*)::int FROM goods_receipts WHERE purchase_order_id=$1) AS receipts,
        (SELECT count(*)::int FROM shipments WHERE purchase_order_id=$1) AS shipments,
        (SELECT count(*)::int FROM stock_movements WHERE source_type='PURCHASE_ORDER' AND source_id=$1) AS movements,
        (SELECT count(*)::int FROM audit_logs WHERE action='PURCHASE_DRAFT_EDIT' AND after_json->>'id'=$1::text) AS edits`,[order.id])).rows[0],
    });
    return {...f,supplier,prod,added,order,body,path,edit,snapshot};
  }catch(e){await f.app.close();throw e;}
}

test('UC31 draft edits calculate exact totals, retain line identity/source and publish only the newly submitted snapshot',async()=>{
  const f=await setup();try{
    const before=await f.snapshot(),key=randomUUID();
    const response=await f.edit(f.body,{key});assert.equal(response.status,200);const result=await response.json();
    assert.deepEqual(result,{id:f.order.id,status:'DRAFT',version:2,total:'370.35'});
    const after=await f.snapshot();assert.deepEqual(after,{...before,po:{...before.po,version:2,total_amount:'370.35'},
      lines:[{...before.lines[0],quantity_ordered:3,unit_cost:'123.45'}],effects:{...before.effects,edits:1}});
    const proof=(await f.db.query("SELECT before_json,after_json FROM audit_logs WHERE action='PURCHASE_DRAFT_EDIT' AND after_json->>'id'=$1 ORDER BY audit_logs.id",[f.order.id])).rows;
    assert.equal(proof.length,1);assert.deepEqual(proof[0].before_json.lines,before.lines);assert.equal(proof[0].after_json.reason,f.body.reason);
    assert.equal((await f.edit({...f.body,reason:`  ${f.body.reason}  `},{key})).status,200);assert.deepEqual(await f.snapshot(),after);
    assert.equal((await f.edit({...f.body,reason:'Changed normalized intent'},{key})).status,409);assert.deepEqual(await f.snapshot(),after);
    const submitted=await f.request(`/purchase-orders/${f.order.id}/submit`,{expectedVersion:2},{actor:'warehouse'});assert.equal(submitted.status,201);
    const approval=(await f.db.query("SELECT requested_amount,requested_version,request_payload FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1",[f.order.id])).rows[0];
    assert.equal(approval.requested_amount,'370.35');assert.equal(approval.requested_version,3);assert.equal(approval.request_payload.lines[0].quantity,3);
    assert.deepEqual(await (await f.edit(f.body,{key})).json(),result);
  }finally{await f.app.close();}
});

test('UC31 can change supplier/add/remove draft lines with frozen original line evidence and no stock/financial effects',async()=>{
  const f=await setup();try{
    const before=await f.snapshot();
    const supplier=(await f.db.query("INSERT INTO suppliers(code,name,status) VALUES($1,'Replacement supplier','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id;
    const response=await f.edit({...f.body,supplierId:supplier,lines:[{productId:f.added.id,quantity:7,unitCost:'0.10'}]});assert.equal(response.status,200);
    const after=await f.snapshot();assert.deepEqual(after.stock,before.stock);assert.deepEqual(after.effects,{...before.effects,edits:1});
    assert.equal(after.po.supplier_id,supplier);assert.equal(after.po.created_by,before.po.created_by);assert.equal(after.po.total_amount,'0.70');assert.equal(after.po.approved_at,null);
    assert.equal(after.lines.length,1);assert.equal(after.lines[0].product_id,f.added.id);
    const proof=(await f.db.query("SELECT before_json FROM audit_logs WHERE action='PURCHASE_DRAFT_EDIT' AND after_json->>'id'=$1",[f.order.id])).rows[0];assert.deepEqual(proof.before_json.lines,before.lines);
  }finally{await f.app.close();}
});

test('UC31 draft editing refuses invalid fields/forged total, missing CSRF/key, missing authority and stale versions without effects',async()=>{
  const f=await setup();try{
    const before=await f.snapshot();
    for(const data of [{...f.body,total:'1.00'},{...f.body,expectedVersion:'1'},{...f.body,reason:'x'},{...f.body,reason:'Invalid\u0000reason'},
      {...f.body,lines:[]},{...f.body,lines:[...f.body.lines,...f.body.lines]},
      {...f.body,lines:[{...f.body.lines[0],quantity:0}]},{...f.body,lines:[{...f.body.lines[0],unitCost:'1.001'}]},
      {...f.body,lines:[{...f.body.lines[0],quantity:2147483647,unitCost:'9999999999999999.99'}]}]) assert.equal((await f.edit(data)).status,400);
    assert.equal((await f.edit(f.body,{csrf:false})).status,403);assert.equal((await f.edit(f.body,{key:false})).status,400);
    assert.equal((await f.edit(f.body,{actor:'sales'})).status,403);assert.equal((await f.edit({...f.body,expectedVersion:2})).status,409);
    assert.equal((await f.request('/purchase-orders/9223372036854775808/draft',f.body,{actor:'warehouse',method:'PATCH'})).status,400);
    assert.deepEqual(await f.snapshot(),before);
  }finally{await f.app.close();}
});

for(const footprint of ['received','inconsistent-total','submitted','inactive-supplier','inactive-product','inactive-employee','max-version'])test(`UC31 draft edit blocks ${footprint} without repairing source`,async()=>{
  const f=await setup();try{
    if(footprint==='received')await f.db.query('UPDATE purchase_order_items SET quantity_received=1 WHERE purchase_order_id=$1',[f.order.id]);
    if(footprint==='inconsistent-total')await f.db.query('UPDATE purchase_orders SET total_amount=1 WHERE id=$1',[f.order.id]);
    if(footprint==='submitted')assert.equal((await f.request(`/purchase-orders/${f.order.id}/submit`,{expectedVersion:1},{actor:'warehouse'})).status,201);
    if(footprint==='inactive-supplier')await f.db.query("UPDATE suppliers SET status='INACTIVE' WHERE id=$1",[f.supplier]);
    if(footprint==='inactive-product')await f.db.query("UPDATE products SET status='INACTIVE' WHERE id=$1",[f.prod.id]);
    if(footprint==='inactive-employee')await f.db.query("UPDATE employees SET status='INACTIVE' WHERE user_id=$1",[f.actors.warehouse.user.id]);
    if(footprint==='max-version'){await f.db.query('UPDATE purchase_orders SET version=2147483647 WHERE id=$1',[f.order.id]);f.body.expectedVersion=2147483647;}
    const before=await f.snapshot();assert.equal((await f.edit()).status,409);assert.deepEqual(await f.snapshot(),before);
  }finally{await f.app.close();}
});

test('UC31 same-key edits serialize once; edit-versus-submit changes at most one current source version',async()=>{
  const f=await setup();try{
    const key=randomUUID(),results=await Promise.all([f.edit(f.body,{key}),f.edit(f.body,{key})]);assert.deepEqual(results.map(r=>r.status),[200,200]);
    assert.deepEqual(await results[0].json(),await results[1].json());assert.equal((await f.snapshot()).effects.edits,1);
    const outcomes=await Promise.all([f.edit({...f.body,expectedVersion:2,lines:[{...f.body.lines[0],quantity:8}]}),f.request(`/purchase-orders/${f.order.id}/submit`,{expectedVersion:2},{actor:'warehouse'})]);
    assert.equal(outcomes.filter(r=>r.status===409).length,1);assert.equal(outcomes.filter(r=>r.status===200||r.status===201).length,1);
    const after=await f.snapshot();assert.equal(after.po.version,3);assert.equal(after.effects.edits,after.po.status==='DRAFT'?2:1);
    if(after.po.status==='SUBMITTED')assert.equal(after.po.total_amount,'370.35');
  }finally{await f.app.close();}
});

test('UC31 late failure rolls back draft lines/header/edit proof/operation key together and original-key retry succeeds',async()=>{
  const f=await setup(),service=f.app.get(ProcurementService),original=service.operation;try{
    const before=await f.snapshot(),key=randomUUID();
    service.operation=function(k,a,p,work,authorize){return original.call(this,k,a,p,async client=>{await work(client);throw Error('Injected after edit writes');},authorize);};
    assert.equal((await f.edit(f.body,{key})).status,500);assert.deepEqual(await f.snapshot(),before);
    service.operation=original;assert.equal((await f.edit(f.body,{key})).status,200);assert.equal((await f.snapshot()).effects.edits,1);
  }finally{service.operation=original;await f.app.close();}
});

test('UC31 edit rechecks natural session expiry after a native PO lock wait and leaves the draft untouched', {timeout:30000},async()=>{
  const f=await setup(),acquire=f.db.acquireClient,blocker=await acquire.call(f.db);let reached,pending,timer;
  const waiting=new Promise(r=>{reached=r;});try{
    const before=await f.snapshot();assert.equal((await blocker.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
    await blocker.query('BEGIN');await blocker.query('SELECT id FROM purchase_orders WHERE id=$1 FOR UPDATE',[f.order.id]);
    f.db.acquireClient=async function(){const client=await acquire.call(this),query=client.query,release=client.release;
      client.query=function(...args){if(typeof args[0]==='string'&&args[0].includes('SELECT supplier_id,status,version,approved_at,total_amount FROM purchase_orders'))reached();return query.apply(this,args);};
      client.release=function(...args){client.query=query;client.release=release;return release.apply(this,args);};return client;};
    pending=f.edit();await Promise.race([waiting,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Edit did not reach PO lock')),10000);})]);clearTimeout(timer);
    await f.db.query('UPDATE auth_sessions SET expires_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',[f.actors.warehouse.user.id]);
    await blocker.query('COMMIT');assert.equal((await pending).status,401);assert.deepEqual(await f.snapshot(),before);
  }finally{clearTimeout(timer);await blocker.query('ROLLBACK').catch(()=>{});blocker.release();f.db.acquireClient=acquire;if(pending)await pending.catch(()=>{});await f.app.close();}
});
