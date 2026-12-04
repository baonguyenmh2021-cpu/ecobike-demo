const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_(hang|nguyen)_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('UC39 tests require a local ecobike_test_codex_hang_* database');
}
process.env.OTP_SECRET = 'test-only-reconciliation-secret-32-characters';

test('UC39 records matched and mismatched statements without changing sources', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,
      process.env.DB_NAME);
    const period = (await db.query(`SELECT (now() AT TIME ZONE
      'Asia/Bangkok')::date::text AS value`)).rows[0].value;
    const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_phone,subtotal,total_amount,placed_at,fulfillment_method)
      VALUES ($1,'ONLINE','COMPLETED','PAID','Reconciliation Buyer','0900000001',
      300000,300000,now(),'PICKUP') RETURNING id`,
    [`ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`]);
    const paymentReference = `BANK${randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const payment = await db.query(`INSERT INTO payments(order_id,method,amount,status,
      gateway_txn_id,idempotency_key,paid_at) VALUES ($1,'BANK_TRANSFER',300000,
      'SUCCESS',$2,$3,now()) RETURNING id`,
    [order.rows[0].id, paymentReference, `test:${randomUUID()}`]);
    const refundReference = `OUT${randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const refund = await db.query(`INSERT INTO refunds(order_id,payment_id,amount,status,
      refund_key,gateway_ref,completed_at) VALUES ($1,$2,100000,'SUCCESS',$3,$4,now())
      RETURNING id`, [order.rows[0].id, payment.rows[0].id,
      `test:${randomUUID()}`, refundReference]);
    const sourceBefore = await db.query(`SELECT p.amount AS payment_amount,
      p.gateway_txn_id,r.amount AS refund_amount,r.gateway_ref
      FROM payments p JOIN refunds r ON r.payment_id=p.id WHERE p.id=$1`,
    [payment.rows[0].id]);

    async function login(identifier) {
      const response = await fetch(`${base}/auth/login`, { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password: 'Demo@1234' }) });
      assert.equal(response.status, 200);
      return (response.headers.get('set-cookie') ?? '').split(';')[0];
    }
    const endpoint = `${base}/reconciliations`;
    assert.equal((await fetch(endpoint)).status, 401);
    assert.equal((await fetch(endpoint, { headers: {
      cookie: await login('demo_user') } })).status, 403);
    const cookie = await login('demo_accountant');
    const session = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
    assert.ok(session.permissions.includes('UC39'));
    const post = (key, body, csrf = session.csrfToken) => fetch(endpoint, {
      method: 'POST', headers: { cookie, 'content-type': 'application/json',
        'x-csrf-token': csrf, 'idempotency-key': key }, body: JSON.stringify(body),
    });
    const paymentBody = { sourceType: 'PAYMENT', sourceId: payment.rows[0].id,
      gateway: 'BANK_TRANSFER', periodDate: period,
      externalReference: paymentReference, gatewayAmount: '300000', gatewayFee: '0' };
    assert.equal((await post(randomUUID(), paymentBody, 'wrong')).status, 403);
    assert.equal((await post(randomUUID(), { ...paymentBody,
      periodDate: '2999-01-01' })).status, 400);
    const key = randomUUID();
    const [first, retry] = await Promise.all([post(key, paymentBody), post(key, paymentBody)]);
    assert.equal(first.status, 201); assert.equal(retry.status, 201);
    const outcomes = [await first.json(), await retry.json()];
    assert.deepEqual(outcomes.map((row) => row.changed).sort(), [false, true]);
    assert.ok(outcomes.every((row) => row.status === 'MATCHED'));
    assert.equal((await post(key, { ...paymentBody, gatewayAmount: '299999' })).status, 409);

    const mismatch = await post(randomUUID(), { sourceType: 'REFUND',
      sourceId: refund.rows[0].id, gateway: 'BANK_TRANSFER', periodDate: period,
      externalReference: `DIFF${randomUUID().replaceAll('-', '').slice(0, 12)}`,
      gatewayAmount: '99999', gatewayFee: '50' });
    assert.equal(mismatch.status, 201);
    const mismatchBody = await mismatch.json();
    assert.equal(mismatchBody.status, 'MISMATCH');
    assert.deepEqual(mismatchBody.mismatchReasons.sort(), ['AMOUNT', 'FEE', 'REFERENCE']);
    const corrected = await post(randomUUID(), { sourceType: 'REFUND',
      sourceId: refund.rows[0].id, gateway: 'BANK_TRANSFER', periodDate: period,
      externalReference: refundReference, gatewayAmount: '100000', gatewayFee: '0' });
    assert.equal(corrected.status, 201);
    assert.equal((await corrected.json()).status, 'MATCHED');

    const rows = await db.query(`SELECT id,payment_id,refund_id,status,expected_amount,
      gateway_amount,gateway_fee FROM payment_reconciliations
      WHERE payment_id=$1 OR refund_id=$2 ORDER BY id`,
    [payment.rows[0].id, refund.rows[0].id]);
    assert.equal(rows.rows.length, 2);
    assert.ok(rows.rows.every((row) => Boolean(row.payment_id) !== Boolean(row.refund_id)));
    assert.ok(rows.rows.every((row) => row.status === 'MATCHED'));
    const sourceAfter = await db.query(`SELECT p.amount AS payment_amount,
      p.gateway_txn_id,r.amount AS refund_amount,r.gateway_ref
      FROM payments p JOIN refunds r ON r.payment_id=p.id WHERE p.id=$1`,
    [payment.rows[0].id]);
    assert.deepEqual(sourceAfter.rows[0], sourceBefore.rows[0]);
    const listing = await (await fetch(`${endpoint}?periodDate=${period}&status=MATCHED`,
      { headers: { cookie } })).json();
    assert.ok(listing.reconciliations.some((row) => row.sourceId === payment.rows[0].id));
    assert.ok(listing.reconciliations.some((row) => row.sourceId === refund.rows[0].id));
    const audits = await db.query(`SELECT count(*)::int AS count FROM audit_logs
      WHERE action='PAYMENT_RECONCILED' AND entity='payment_reconciliations'
        AND entity_id=ANY($1::bigint[])`, [rows.rows.map((row) => row.id)]);
    assert.ok(audits.rows[0].count >= 2);
  } finally { await app.close(); }
});
