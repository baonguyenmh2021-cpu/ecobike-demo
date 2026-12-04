const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { OrdersService } = require('../dist/modules/orders/orders.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Payment tests require local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-payments-secret-of-32-characters';

test('UC12 records verified bank transfers and cash exactly once', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,
      process.env.DB_NAME);
    const stock = (await db.query(`SELECT i.product_id FROM inventories i
      WHERE i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity>=1
      ORDER BY i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity DESC
      LIMIT 1`)).rows[0];
    assert.ok(stock);
    const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_phone,shipping_address,subtotal,total_amount,placed_at,
      fulfillment_method,hold_expires_at)
      VALUES ($1,'ONLINE','PLACED','UNPAID','Payment Buyer','0900000001','Test address',
      200,200,now(),'DELIVERY',now()+interval '30 minutes') RETURNING id`, [code]);
    const orderId = order.rows[0].id;
    const item = await db.query(`INSERT INTO order_items(order_id,product_id,
      quantity,unit_price,sku_snapshot,name_snapshot)
      VALUES ($1,$2,1,200,'TEST','Test payment product') RETURNING id`,
    [orderId, stock.product_id]);
    await db.query(`INSERT INTO inventory_reservations(order_item_id,quantity,status,
      expires_at,operation_key) VALUES ($1,1,'HELD',now()+interval '30 minutes',$2)`,
    [item.rows[0].id, `hold:${code}`]);
    assert.equal((await db.query(`UPDATE inventories SET reserved_quantity=
      reserved_quantity+1 WHERE product_id=$1 AND quantity_on_hand-
      reserved_quantity-quarantine_quantity>=1`, [stock.product_id])).rowCount, 1);
    await db.query(`INSERT INTO audit_logs(action,entity,entity_id,after_json)
      VALUES ('CHECKOUT_PLACED','orders',$1,$2::json)`,
    [orderId, JSON.stringify({ paymentPreference: 'BANK_TRANSFER' })]);
    const target = `${base}/staff/payments/${orderId}`;
    assert.equal((await fetch(target)).status, 401);
    async function login(identifier) {
      const response = await fetch(`${base}/auth/login`, { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password: 'Demo@1234' }) });
      assert.equal(response.status, 200);
      return (response.headers.get('set-cookie') ?? '').split(';')[0];
    }
    assert.equal((await fetch(target, { headers: { cookie: await login('demo_user') } })).status, 403);
    const cookie = await login('demo_accountant');
    const session = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
    assert.ok(session.permissions.includes('UC12'));
    const listing = await (await fetch(`${base}/staff/payments`,
      { headers: { cookie } })).json();
    assert.ok(listing.orders.some((row) => row.id === orderId));
    const key1 = randomUUID();
    const reference1 = `BANK${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const body1 = { amount: '100', bankReference: reference1,
      evidenceNote: 'Matched bank statement line and payer details' };
    const confirm = (key, body = body1, csrf = session.csrfToken) => fetch(
      `${target}/bank-transfer`, { method: 'POST',
        headers: { cookie, 'content-type': 'application/json',
          'x-csrf-token': csrf, 'idempotency-key': key },
        body: JSON.stringify(body) });
    assert.equal((await confirm(key1, body1, 'wrong')).status, 403);
    assert.equal((await confirm(key1, { ...body1, evidenceNote: 'short' })).status, 400);
    const [first, retry] = await Promise.all([confirm(key1), confirm(key1)]);
    assert.equal(first.status, 201); assert.equal(retry.status, 201);
    const outcomes = [await first.json(), await retry.json()];
    assert.deepEqual(outcomes.map((value) => value.changed).sort(), [false, true]);
    assert.ok(outcomes.every((value) => value.paymentStatus === 'PARTIALLY_PAID'));
    assert.equal((await confirm(key1, { ...body1, amount: '101' })).status, 409);
    assert.equal((await confirm(randomUUID(), body1)).status, 409);
    assert.equal((await confirm(randomUUID(), { ...body1, amount: '200',
      bankReference: `BANK${randomUUID().replaceAll('-', '').slice(0, 12)}` })).status, 409);
    const key2 = randomUUID();
    const body2 = { ...body1,
      bankReference: `BANK${randomUUID().replaceAll('-', '').slice(0, 12)}` };
    const final = await confirm(key2, body2);
    assert.equal(final.status, 201);
    assert.equal((await final.json()).paymentStatus, 'PAID');
    const recorded = await db.query(`
      SELECT o.status,o.payment_status,
        (SELECT count(*)::int FROM payments p WHERE p.order_id=o.id) AS payment_count,
        (SELECT count(*)::int FROM cash_transactions c JOIN payments p
          ON c.source_type='PAYMENT' AND c.source_id=p.id
          WHERE p.order_id=o.id AND c.status='POSTED') AS cash_count,
        (SELECT sum(p.amount) FROM payments p WHERE p.order_id=o.id
          AND p.status='SUCCESS') AS paid FROM orders o WHERE o.id=$1`, [orderId]);
    assert.equal(recorded.rows[0].status, 'PLACED');
    assert.equal(recorded.rows[0].payment_status, 'PAID');
    assert.equal(recorded.rows[0].payment_count, 2);
    assert.equal(recorded.rows[0].cash_count, 2);
    assert.equal(Number(recorded.rows[0].paid), 200);
    const detail = await (await fetch(target, { headers: { cookie } })).json();
    assert.equal(Number(detail.remaining), 0);
    assert.equal(detail.payments.length, 2);
    await db.query(`UPDATE orders SET hold_expires_at=now()-interval '1 minute'
      WHERE id=$1`, [orderId]);
    await db.query(`UPDATE inventory_reservations
      SET created_at=now()-interval '2 minutes',
        expires_at=now()-interval '1 minute' WHERE order_item_id=$1`, [item.rows[0].id]);
    await app.get(OrdersService).releaseExpiredBatch(50, stock.product_id);
    const expired = await db.query(`SELECT o.status,o.payment_status,r.status AS hold_status,
      (SELECT count(*)::int FROM refunds WHERE order_id=o.id AND status='PENDING')
        AS refund_count FROM orders o JOIN order_items oi ON oi.order_id=o.id
      JOIN inventory_reservations r ON r.order_item_id=oi.id WHERE o.id=$1`, [orderId]);
    assert.deepEqual(expired.rows[0], { status: 'CANCEL_REQUESTED',
      payment_status: 'PAID', hold_status: 'RELEASED', refund_count: 2 });
    await app.get(OrdersService).releaseExpiredBatch(50, stock.product_id);
    assert.equal((await db.query(`SELECT count(*)::int AS count FROM refunds
      WHERE order_id=$1`, [orderId])).rows[0].count, 2);
  } finally { await app.close(); }
});
