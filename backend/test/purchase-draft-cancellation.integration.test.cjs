const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { setupWorkflowContext } = require('./helpers/workflow-fixture.cjs');
const { ProcurementService } = require('../dist/modules/procurement/procurement.service');

async function setup() {
  const ctx = await setupWorkflowContext(['warehouse','sales','manager']);
  try {
    assert.equal((await ctx.db.query('SELECT current_database() AS name')).rows[0].name, process.env.DB_NAME);
    const username = `draft_cancel_${randomUUID().replaceAll('-','').slice(0,12)}`;
    const fixture = await ctx.db.acquireClient();
    try {
      assert.equal((await fixture.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
      await fixture.query('BEGIN');
      const user = (await fixture.query(`INSERT INTO users(username,email,password_hash,role_id,status,verified_at,email_verified_at)
        SELECT $1,$2,password_hash,role_id,'ACTIVE',now(),now() FROM users WHERE username='demo_warehouse' RETURNING id`,[username,`${username}@example.test`])).rows[0];
      assert.ok(user);
      await fixture.query("INSERT INTO employees(user_id,employee_code,department,status) VALUES($1,$2,'TEST','ACTIVE')",[user.id,`DC-${randomUUID()}`]);
      await fixture.query('COMMIT');
    } catch (e) { await fixture.query('ROLLBACK'); throw e; } finally { fixture.release(); }
    ctx.actors.warehouse = await ctx.loginAs(username);
    const supplier = (await ctx.db.query("INSERT INTO suppliers(code,name,status) VALUES($1,'Draft cancellation supplier','ACTIVE') RETURNING id", [randomUUID()])).rows[0].id;
    const prod = await ctx.createAccessoryProduct({ quantity: 0, price: '1000.00', cost: '100.00' });
    const created = await ctx.request('/purchase-orders', { supplierId: supplier, lines: [{ productId: prod.id, quantity: 2, unitCost: '123.45' }] }, { actor: 'warehouse' });
    assert.equal(created.status, 201);
    const order = await created.json();
    const body = { expectedVersion: order.version, reason: 'Warehouse cancels an unused purchase draft' };
    const path = `/purchase-orders/${order.id}/cancel-draft`;
    const snapshot = async () => ({
      po: (await ctx.db.query('SELECT status,version,total_amount,approved_at FROM purchase_orders WHERE id=$1', [order.id])).rows[0],
      lines: (await ctx.db.query('SELECT id,product_id,quantity_ordered,quantity_received,unit_cost FROM purchase_order_items WHERE purchase_order_id=$1 ORDER BY purchase_order_items.id', [order.id])).rows,
      approval: (await ctx.db.query("SELECT count(*)::int AS count FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1", [order.id])).rows[0].count,
      inventory: (await ctx.db.query('SELECT quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost,version FROM inventories WHERE product_id=$1', [prod.id])).rows[0],
      movements: (await ctx.db.query('SELECT count(*)::int AS count FROM stock_movements WHERE product_id=$1', [prod.id])).rows[0].count,
      audit: (await ctx.db.query("SELECT count(*)::int AS count FROM audit_logs WHERE action='PROCUREMENT_OPERATION' AND after_json->'payload'->>'action'='CANCEL_DRAFT' AND after_json->'payload'->>'id'=$1", [String(order.id)])).rows[0].count,
    });
    return { ...ctx, order, body, path, snapshot, supplier, prod };
  } catch (e) { await ctx.app.close(); throw e; }
}

test('UC31 draft cancellation preserves lines/stock/approval state and records exactly one actor-bound operation', async () => {
  const f = await setup();
  try {
    const before = await f.snapshot(), key = randomUUID();
    const response = await f.request(f.path, f.body, { actor: 'warehouse', key });
    assert.equal(response.status, 201); const result = await response.json();
    assert.deepEqual(result, { id: f.order.id, status: 'CANCELED', version: 2, total: '246.90' });
    const detailResponse = await f.request(`/purchase-orders/${f.order.id}`,undefined,{actor:'warehouse'});
    assert.equal(detailResponse.status,200);
    const detail = await detailResponse.json();
    assert.equal(detail.cancellation.reason,f.body.reason);assert.equal(detail.cancellation.kind,'DRAFT');
    assert.equal(detail.cancellation.actorId,f.actors.warehouse.user.id);assert.ok(Number.isFinite(Date.parse(detail.cancellation.recordedAt)));
    const after = await f.snapshot();
    assert.deepEqual(after, { ...before, po: { ...before.po, status: 'CANCELED', version: 2 }, audit: 1 });
    const replay = await f.request(f.path, { ...f.body, reason: `  ${f.body.reason}  ` }, { actor: 'warehouse', key });
    assert.equal(replay.status, 201); assert.deepEqual(await replay.json(), result);
    assert.equal((await f.request(f.path, { ...f.body, reason: 'Changed cancellation intention' }, { actor: 'warehouse', key })).status, 409);
    assert.equal((await f.request(f.path, f.body, { actor: 'warehouse' })).status, 409);
    assert.deepEqual(await f.snapshot(), after);
    assert.equal((await f.request(`/purchase-orders/${f.order.id}/submit`, { expectedVersion: 2 }, { actor: 'warehouse' })).status, 409);
    assert.deepEqual(await f.snapshot(), after);
  } finally { await f.app.close(); }
});

test('UC31 stale/invalid/unauthorized/CSRF/unknown-property requests have no cancellation effect', async () => {
  const f = await setup();
  try {
    const before = await f.snapshot();
    assert.equal((await f.request(f.path, { ...f.body, expectedVersion: 2 }, { actor: 'warehouse' })).status, 409);
    assert.equal((await f.request(f.path, { ...f.body, reason: '   ' }, { actor: 'warehouse' })).status, 400);
    assert.equal((await f.request(f.path, { ...f.body, reason: 'Invalid\u0000reason' }, { actor: 'warehouse' })).status, 400);
    assert.equal((await f.request(f.path, { ...f.body, status: 'CANCELED' }, { actor: 'warehouse' })).status, 400);
    assert.equal((await f.request(f.path, f.body, { actor: 'sales' })).status, 403);
    const actor = f.actors.warehouse;
    const raw = await fetch(`${f.base}${f.path}`, { method: 'POST', headers: { cookie: actor.cookie, 'content-type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify(f.body) });
    assert.equal(raw.status, 403);
    assert.deepEqual(await f.snapshot(), before);
  } finally { await f.app.close(); }
});

test('UC31 cancel and submit race serializes on the PO with one transition and no partial cancellation', async () => {
  const f = await setup();
  try {
    const results = await Promise.all([
      f.request(f.path, f.body, { actor: 'warehouse' }),
      f.request(`/purchase-orders/${f.order.id}/submit`, { expectedVersion: 1 }, { actor: 'warehouse' }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201,409]);
    const state = await f.snapshot(); assert.equal(state.po.version, 2);
    assert.ok(['SUBMITTED','CANCELED'].includes(state.po.status));
    assert.equal(state.approval, state.po.status === 'SUBMITTED' ? 1 : 0);
    assert.equal(state.audit, state.po.status === 'CANCELED' ? 1 : 0);
    assert.equal(state.po.total_amount, '246.90');
  } finally { await f.app.close(); }
});

test('UC31 cancellation rollback leaves no state, line or operation audit change', async () => {
  const f = await setup(), service = f.app.get(ProcurementService);
  const original = service.operation;
  try {
    const before = await f.snapshot(), key = randomUUID();
    service.operation = function(key,actor,payload,work,authorize) {
      return original.call(this,key,actor,payload,async client => { await work(client); throw new Error('Controlled draft-cancellation rollback'); },authorize);
    };
    assert.equal((await f.request(f.path, f.body, { actor: 'warehouse', key })).status, 500);
    assert.deepEqual(await f.snapshot(), before);
    service.operation = original;
    assert.equal((await f.request(f.path, f.body, { actor: 'warehouse', key })).status, 201);
    assert.equal((await f.snapshot()).audit, 1);
  } finally { service.operation = original; await f.app.close(); }
});

test('UC31 matching concurrent cancellations replay one operation and preserve the original proof', async () => {
  const f = await setup();
  try {
    const key = randomUUID();
    const responses = await Promise.all([f.request(f.path,f.body,{actor:'warehouse',key}), f.request(f.path,f.body,{actor:'warehouse',key})]);
    assert.deepEqual(responses.map(r=>r.status),[201,201]);
    assert.deepEqual(await responses[0].json(),await responses[1].json());
    assert.equal((await f.snapshot()).audit,1);
  } finally { await f.app.close(); }
});

test('UC31 inactive employment blocks draft writes without locking or mutating the user account', async () => {
  const f = await setup();
  try {
    assert.equal((await f.db.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
    await f.db.query("UPDATE employees SET status='INACTIVE' WHERE user_id=$1",[f.actors.warehouse.user.id]);
    const before=await f.snapshot();
    assert.equal((await f.request(f.path,f.body,{actor:'warehouse'})).status,409);
    assert.equal((await f.request('/auth/me',undefined,{actor:'warehouse'})).status,200);
    assert.equal((await f.db.query('SELECT status FROM users WHERE id=$1',[f.actors.warehouse.user.id])).rows[0].status,'ACTIVE');
    assert.deepEqual(await f.snapshot(),before);
  } finally { await f.app.close(); }
});

for (const footprint of ['approval','received-line','submitted','max-version']) test(`UC31 draft cancellation refuses ${footprint} without removing original evidence`, async () => {
  const f = await setup();
  try {
    assert.equal((await f.db.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
    if (footprint === 'approval') await f.db.query(`INSERT INTO approval_requests(approval_type,ref_type,ref_id,requested_by,requested_amount,status,reason)
      VALUES('PURCHASE_ORDER','purchase_orders',$1,$2,246.90,'SUBMITTED','Deliberate legacy draft-reference fixture')`,[f.order.id,f.actors.warehouse.user.id]);
    if (footprint === 'received-line') await f.db.query('UPDATE purchase_order_items SET quantity_received=1 WHERE purchase_order_id=$1',[f.order.id]);
    if (footprint === 'submitted') assert.equal((await f.request(`/purchase-orders/${f.order.id}/submit`,{expectedVersion:1},{actor:'warehouse'})).status,201);
    if (footprint === 'max-version') { await f.db.query('UPDATE purchase_orders SET version=2147483647 WHERE id=$1',[f.order.id]);f.body.expectedVersion=2147483647; }
    const before = await f.snapshot();
    assert.equal((await f.request(f.path,f.body,{actor:'warehouse'})).status,409);
    assert.deepEqual(await f.snapshot(),before);
  } finally { await f.app.close(); }
});

test('UC31 can retire an unused draft after its supplier/product becomes inactive, without reactivating them', async () => {
  const f = await setup();
  try {
    assert.equal((await f.db.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
    await f.db.query("UPDATE suppliers SET status='INACTIVE' WHERE id=$1",[f.supplier]);
    await f.db.query("UPDATE products SET status='INACTIVE' WHERE id=$1",[f.prod.id]);
    assert.equal((await f.request(f.path,f.body,{actor:'warehouse'})).status,201);
    assert.equal((await f.db.query('SELECT status FROM suppliers WHERE id=$1',[f.supplier])).rows[0].status,'INACTIVE');
    assert.equal((await f.db.query('SELECT status FROM products WHERE id=$1',[f.prod.id])).rows[0].status,'INACTIVE');
    assert.equal((await f.snapshot()).audit,1);
  } finally { await f.app.close(); }
});

test('UC31 revalidates a session revoked by real logout after HTTP guard but before caller authorization', {timeout:30000}, async () => {
  const f = await setup(), service = f.app.get(ProcurementService), original = service.operation;
  let entered, release;
  const reached = new Promise(resolve=>{entered=resolve;});
  const gate = new Promise(resolve=>{release=resolve;});
  let pending, timer;
  try {
    const before = await f.snapshot();
    service.operation = function(key,actor,payload,work,authorize) {
      return original.call(this,key,actor,payload,work,async client=>{entered();await gate;await authorize(client);});
    };
    pending = f.request(f.path,f.body,{actor:'warehouse'});
    await Promise.race([reached,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Cancellation never reached caller authorization barrier')),10000);})]);
    clearTimeout(timer);
    assert.equal((await f.request('/auth/logout',{}, {actor:'warehouse'})).status,204);
    release();
    assert.equal((await pending).status,401);
    assert.deepEqual(await f.snapshot(),before);
  } finally { clearTimeout(timer);release();service.operation=original;if(pending)await pending.catch(()=>{});await f.app.close(); }
});

test('UC31 live expiry is rechecked after a real PO row-lock wait before cancellation writes', {timeout:30000}, async () => {
  const f = await setup(), originalAcquire = f.db.acquireClient;
  const blocker = await originalAcquire.call(f.db);
  let reached, pending, timer;
  const waiting = new Promise(resolve=>{reached=resolve;});
  try {
    const before = await f.snapshot();
    assert.equal((await blocker.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM purchase_orders WHERE id=$1 FOR UPDATE',[f.order.id]);
    f.db.acquireClient = async function() {
      const client = await originalAcquire.call(this), query = client.query, release = client.release;
      client.query = function(...args) {
        if (typeof args[0] === 'string' && args[0].includes('SELECT status,version,approved_at,total_amount FROM purchase_orders')) reached();
        return query.apply(this,args);
      };
      client.release = function(...args) { client.query=query;client.release=release;return release.apply(this,args); };
      return client;
    };
    pending = f.request(f.path,f.body,{actor:'warehouse'});
    await Promise.race([waiting,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Cancellation did not reach the native PO lock')),10000);})]);
    clearTimeout(timer);
    assert.equal((await f.db.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
    await f.db.query('UPDATE auth_sessions SET expires_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',[f.actors.warehouse.user.id]);
    await blocker.query('COMMIT');
    assert.equal((await pending).status,401);
    assert.deepEqual(await f.snapshot(),before);
  } finally {
    clearTimeout(timer);await blocker.query('ROLLBACK').catch(()=>{});blocker.release();f.db.acquireClient=originalAcquire;
    if(pending)await pending.catch(()=>{});await f.app.close();
  }
});
