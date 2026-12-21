'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const {Client} = require('pg');
const {canonicalData,validateDataset,assertTarget,guard,applyOnClient,run,ACTION} = require('./extend-neon-demo-catalogue.cjs');

test('approved dataset validates exact money/quantity, actual asset bytes and target boundaries',()=>{
  const data=canonicalData();assert.match(validateDataset(data),/^[a-f0-9]{64}$/);
  for(const change of [d=>{d.products[0].listPrice='1.00'},d=>{d.products[0].openingQty++},
    d=>{d.products[0].unitCost='0.00'},d=>{d.products[0].media.images[0].path='/../secret.jpg'},
    d=>{d.products[0].media.images[0].sha256='0'.repeat(64)},d=>{d.userApprovedAdditionalBootstrap=false}]) {
    const invalid=structuredClone(data);change(invalid);assert.throws(()=>validateDataset(invalid));
  }
  assert.throws(()=>assertTarget({host:'127.0.0.1',database:'ecobike_db'},'ecobike_db'));
  assert.throws(()=>assertTarget({host:'remote.example',database:'ecobike_test_codex_x'},'ecobike_test_codex_x'));
  assert.throws(()=>assertTarget({connectionString:'postgres://x:y@localhost/neondb'},'neondb'));
  assert.throws(()=>assertTarget({connectionString:'postgres://x:y@ep-demo.neon.tech/ecobike_db'},'ecobike_db'));
});

test('guarded PostgreSQL opening is atomic, append-only, replay-safe and serializes concurrent calls',async()=>{
  const expected=process.env.DB_NAME||'';
  const config={host:process.env.DB_HOST,port:Number(process.env.DB_PORT||5432),database:expected,
    user:process.env.DB_USER,password:process.env.DB_PASSWORD};
  assertTarget(config,expected);
  const data=canonicalData(), namespace=randomBytes(6).toString('hex'), options={testNamespace:namespace};
  const c=new Client(config);await c.connect();
  try {
    await guard(c,expected);
    const before=await c.query('SELECT id::text,sku,status,list_price::text FROM products ORDER BY products.id');
    const unaffected=await c.query(`SELECT (SELECT count(*)::int FROM purchase_orders) po,
      (SELECT count(*)::int FROM goods_receipts) receipts,(SELECT count(*)::int FROM debts) debts,
      (SELECT count(*)::int FROM cash_transactions) cash,(SELECT count(*)::int FROM approval_requests) approvals,
      (SELECT count(*)::int FROM warranties) warranties`);
    const owner=(await c.query("SELECT id::text FROM users WHERE username='demo_owner'")).rows[0]?.id;
    assert.ok(owner);
    await guard(c,expected);
    await c.query(`INSERT INTO warranty_policies(version_code,vehicle_months,battery_months,motor_months,terms,effective_at,approved_by)
      VALUES($1,12,6,12,'ISOLATED TEST FIXTURE',now()-interval '1 day',$2)`,[namespace+'_DEMO-V1',owner]);
    // Fault occurs at the actual audit INSERT after all product/stock writes.
    // Rollback must remove every effect; no history is deleted to clean up.
    await c.query('BEGIN');await guard(c,expected);
    const realQuery=c.query.bind(c);
    const fault=Object.create(c);fault.query=async(sql,...args)=>{
      if(typeof sql==='string'&&/INSERT INTO audit_logs/.test(sql))throw new Error('TEST_AUDIT_WRITE_FAILURE');
      return realQuery(sql,...args);
    };
    await assert.rejects(applyOnClient(fault,config,expected,data,options),/TEST_AUDIT_WRITE_FAILURE/);
    await c.query('ROLLBACK');
    assert.equal((await c.query('SELECT count(*)::int n FROM products WHERE sku LIKE $1',[namespace+'_%'])).rows[0].n,0);
    assert.equal((await c.query('SELECT count(*)::int n FROM stock_movements WHERE operation_key LIKE $1',[namespace+'_%'])).rows[0].n,0);
    const [a,b]=await Promise.all([run(config,expected,data,options),run(config,expected,data,options)]);
    assert.deepEqual([a.replayed,b.replayed].sort(),[false,true]);
    assert.deepEqual(a.products,b.products);
    const ids=a.products.map(p=>p.id);
    assert.equal(ids.length,12);
    const totals=(await c.query(`SELECT (SELECT count(*)::int FROM vehicle_units WHERE product_id=ANY($1::bigint[])) units,
      (SELECT count(*)::int FROM product_images WHERE product_id=ANY($1::bigint[])) images,
      (SELECT count(*)::int FROM stock_movements WHERE product_id=ANY($1::bigint[])) movements,
      (SELECT sum(quantity_on_hand)::int FROM inventories WHERE product_id=ANY($1::bigint[])) qty`,[ids])).rows[0];
    assert.deepEqual(totals,{units:24,images:24,movements:28,qty:104});
    assert.equal((await c.query('SELECT count(*)::int n FROM stock_movements WHERE product_id=ANY($1::bigint[]) AND (actor_id IS NOT NULL OR movement_type<>$2 OR source_type<>$3)',[ids,'OPENING','DEMO_CATALOG_BOOTSTRAP'])).rows[0].n,0);
    assert.deepEqual((await c.query('SELECT id::text,sku,status,list_price::text FROM products WHERE NOT(id=ANY($1::bigint[])) ORDER BY products.id',[ids])).rows,before.rows);
    assert.deepEqual((await c.query(`SELECT (SELECT count(*)::int FROM purchase_orders) po,
      (SELECT count(*)::int FROM goods_receipts) receipts,(SELECT count(*)::int FROM debts) debts,
      (SELECT count(*)::int FROM cash_transactions) cash,(SELECT count(*)::int FROM approval_requests) approvals,
      (SELECT count(*)::int FROM warranties) warranties`)).rows,unaffected.rows);
    // Actual later reservation/version stays intact on a new invocation.
    await guard(c,expected);await c.query('UPDATE inventories SET reserved_quantity=1,version=version+1 WHERE product_id=$1',[ids[0]]);
    const inventory=(await c.query('SELECT * FROM inventories WHERE product_id=$1',[ids[0]])).rows;
    const replay=await run(config,expected,data,options);assert.equal(replay.replayed,true);
    assert.deepEqual((await c.query('SELECT * FROM inventories WHERE product_id=$1',[ids[0]])).rows,inventory);
    // Restore this isolated reservation using a normal version increment; no deletion.
    await guard(c,expected);await c.query('UPDATE inventories SET reserved_quantity=0,version=version+1 WHERE product_id=$1',[ids[0]]);
    const changed=structuredClone(data);changed.products[0].description+=' Changed intent';
    await assert.rejects(run(config,expected,changed,options),/INVALID_OR_CHANGED_BOOTSTRAP_PROOF/);
    // A damaged original proof cannot trigger repair or another opening.
    const badns=randomBytes(6).toString('hex');await guard(c,expected);
    await c.query(`INSERT INTO audit_logs(action,entity,after_json) VALUES($1,'products',$2::json)`,[ACTION,JSON.stringify({batchKey:badns+'_'+data.batchKey})]);
    await assert.rejects(run(config,expected,data,{testNamespace:badns}),/INVALID_OR_CHANGED_BOOTSTRAP_PROOF/);
    assert.equal((await c.query('SELECT count(*)::int n FROM products WHERE sku LIKE $1',[badns+'_%'])).rows[0].n,0);
    const collision=randomBytes(6).toString('hex');await guard(c,expected);
    await c.query(`INSERT INTO products(sku,name,product_kind,category_id,list_price,status)
      SELECT $1,'Existing collision fixture','ACCESSORY',category_id,1,'DRAFT' FROM products ORDER BY products.id LIMIT 1`,[collision+'_XD001']);
    await assert.rejects(run(config,expected,data,{testNamespace:collision}),/SKU_ALREADY_EXISTS_WITHOUT_ORIGINAL_BATCH/);
    await assert.rejects(run(config,expected,data,{testNamespace:'../bad'}),/UNSAFE_TEST_NAMESPACE/);
    // Preserve all immutable test history, retire only this run's products.
    await guard(c,expected);await c.query("UPDATE products SET status='INACTIVE',version=version+1 WHERE id=ANY($1::bigint[]) OR sku=$2",[ids,collision+'_XD001']);
  } finally {await c.query('ROLLBACK').catch(()=>{});await c.end();}
});
