const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Refund tests require local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-refunds-secret-of-at-least-32-characters';

test('UC42 creates eligible refunds and posts only verified payouts once', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,
      process.env.DB_NAME);
    const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_phone,subtotal,total_amount,placed_at,fulfillment_method)
      VALUES ($1,'ONLINE','CANCEL_REQUESTED','PAID','Refund Buyer','0900000001',
      300,300,now(),'PICKUP') RETURNING id`, [code]);
    const orderId = order.rows[0].id;
    const payment = await db.query(`INSERT INTO payments(order_id,method,amount,status,
      gateway_txn_id,idempotency_key,paid_at,reconciled_at)
      VALUES ($1,'BANK_TRANSFER',300,'SUCCESS',$2,$3,now(),now()) RETURNING id`,
    [orderId, `BANK${randomUUID().replaceAll('-', '')}`, `test:${randomUUID()}`]);
    const paymentId = payment.rows[0].id;
    const endpoint = `${base}/staff/refunds`;
    assert.equal((await fetch(endpoint)).status, 401);
    async function login(identifier) {
      const response = await fetch(`${base}/auth/login`, { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password: 'Demo@1234' }) });
      assert.equal(response.status, 200);
      return (response.headers.get('set-cookie') ?? '').split(';')[0];
    }
    assert.equal((await fetch(endpoint, { headers: {
      cookie: await login('demo_user') } })).status, 403);
    const cookie = await login('demo_accountant');
    const session = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
    assert.ok(session.permissions.includes('UC42'));
    const post = (path, key, body, csrf = session.csrfToken) => fetch(
      `${endpoint}${path}`, { method: 'POST',
        headers: { cookie, 'content-type': 'application/json',
          'x-csrf-token': csrf, 'idempotency-key': key },
        body: JSON.stringify(body) });
    const key1 = randomUUID();
    const body1 = { paymentId, amount: '100', reason: 'Canceled order bank refund' };
    assert.equal((await post('', key1, body1, 'wrong')).status, 403);
    assert.equal((await post('', key1, { ...body1, reason: 'short' })).status, 400);
    const first = await post('', key1, body1);
    assert.equal(first.status, 201);
    const firstId = (await first.json()).refundId;
    assert.equal((await (await post('', key1, body1)).json()).changed, false);
    assert.equal((await post('', key1, { ...body1, amount: '101' })).status, 409);
    assert.equal((await post('', randomUUID(), { ...body1, amount: '250' })).status, 409);
    const bankRef1 = `OUT${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const settle1 = { status: 'SUCCESS', bankReference: bankRef1,
      evidenceNote: 'Matched actual outgoing bank statement' };
    const settleKey1 = randomUUID();
    const [settled, retry] = await Promise.all([
      post(`/${firstId}/settle`, settleKey1, settle1),
      post(`/${firstId}/settle`, settleKey1, settle1),
    ]);
    assert.equal(settled.status, 201); assert.equal(retry.status, 201);
    assert.deepEqual([await settled.json(), await retry.json()]
      .map((row) => row.changed).sort(), [false, true]);
    assert.equal((await db.query(`SELECT payment_status FROM orders WHERE id=$1`,
      [orderId])).rows[0].payment_status, 'PARTIALLY_REFUNDED');
    assert.equal((await post(`/${firstId}/settle`, settleKey1,
      { ...settle1, bankReference: 'OTHERBANKREF' })).status, 409);
    const second = await post('', randomUUID(), { ...body1, amount: '200' });
    assert.equal(second.status, 201);
    const secondId = (await second.json()).refundId;
    assert.equal((await post(`/${secondId}/settle`, randomUUID(), settle1)).status, 409);
    assert.equal((await post(`/${secondId}/settle`, randomUUID(), {
      status: 'FAILED', evidenceNote: 'Outgoing transfer rejected by bank',
    })).status, 201);
    const third = await post('', randomUUID(), { ...body1, amount: '200' });
    assert.equal(third.status, 201);
    const thirdId = (await third.json()).refundId;
    assert.equal((await post(`/${thirdId}/settle`, randomUUID(), {
      ...settle1, bankReference: `OUT${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    })).status, 201);
    const result = await db.query(`SELECT o.status,o.payment_status,
      (SELECT count(*)::int FROM cash_transactions c JOIN refunds r
        ON c.source_type='REFUND' AND c.source_id=r.id
        WHERE r.order_id=o.id AND c.status='POSTED') AS cash_count,
      (SELECT COALESCE(sum(amount),0) FROM refunds
        WHERE order_id=o.id AND status='SUCCESS') AS refunded
      FROM orders o WHERE o.id=$1`, [orderId]);
    assert.equal(result.rows[0].payment_status, 'REFUNDED');
    assert.equal(result.rows[0].status, 'CANCELED');
    assert.equal(result.rows[0].cash_count, 2);
    assert.equal(Number(result.rows[0].refunded), 300);
    const listing = await (await fetch(endpoint, { headers: { cookie } })).json();
    assert.ok(listing.refunds.some((row) => row.id === thirdId));
    const product = await db.query(`SELECT id FROM products WHERE status='ACTIVE'
      ORDER BY id LIMIT 1`);
    const returnOrder = await db.query(`INSERT INTO orders(code,channel,status,
      payment_status,receiver_name,receiver_phone,subtotal,total_amount,
      placed_at,fulfillment_method) VALUES ($1,'ONLINE','COMPLETED','PAID',
      'Return Buyer','0900000001',500,500,now(),'PICKUP') RETURNING id`,
    [`ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`]);
    const returnPayment = await db.query(`INSERT INTO payments(order_id,method,
      amount,status,idempotency_key,paid_at) VALUES ($1,'BANK_TRANSFER',500,
      'SUCCESS',$2,now()) RETURNING id`, [returnOrder.rows[0].id,
      `test:${randomUUID()}`]);
    const returnItem = await db.query(`INSERT INTO order_items(order_id,product_id,
      quantity,unit_price,sku_snapshot,name_snapshot) VALUES ($1,$2,1,500,'TEST',
      'Return product') RETURNING id`, [returnOrder.rows[0].id, product.rows[0].id]);
    const returnRequest = await db.query(`INSERT INTO return_requests(code,order_id,
      order_item_id,request_type,requested_qty,approved_qty,status,qc_status,
      net_return_amount,tax_return_amount) VALUES ($1,$2,$3,'RETURN',1,1,
      'COMPLETED','PASSED',100,0) RETURNING id`,
    [`RET${randomUUID().replaceAll('-', '').slice(0, 12)}`,
      returnOrder.rows[0].id, returnItem.rows[0].id]);
    const returnBody = { paymentId: returnPayment.rows[0].id, amount: '100',
      returnRequestId: returnRequest.rows[0].id,
      reason: 'Approved completed return with passed QC' };
    await db.query(`UPDATE return_requests SET approved_qty=NULL WHERE id=$1`,
      [returnRequest.rows[0].id]);
    assert.equal((await post('', randomUUID(), returnBody)).status, 409);
    await db.query(`UPDATE return_requests SET approved_qty=1 WHERE id=$1`,
      [returnRequest.rows[0].id]);
    assert.equal((await post('', randomUUID(), { ...returnBody,
      returnRequestId: undefined })).status, 409);
    assert.equal((await post('', randomUUID(), { ...returnBody, amount: '101' })).status, 409);
    assert.equal((await post('', randomUUID(), returnBody)).status, 201);
  } finally { await app.close(); }
});
