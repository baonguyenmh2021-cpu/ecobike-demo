const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');
const { notificationText } = require('../dist/modules/auth/otp-crypto.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Order tracking tests require a local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-order-tracking-secret-of-32-characters';

test('UC13 guest order access requires an order-bound one-time email challenge', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/orders`;
  const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const otherCode = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const email = `${randomUUID().slice(0, 8)}@example.test`;
  try {
    const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_phone,receiver_email,subtotal,total_amount,placed_at,
      fulfillment_method) VALUES ($1,'ONLINE','PLACED','UNPAID','Guest Buyer',
      '0900000001',$2,500000,500000,now(),'PICKUP') RETURNING id`, [code, email]);
    await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_phone,receiver_email,subtotal,total_amount,placed_at,
      fulfillment_method) VALUES ($1,'ONLINE','PLACED','UNPAID','Another Buyer',
      '0900000002',$2,100000,100000,now(),'PICKUP')`, [otherCode, email]);
    const json = (value) => JSON.stringify(value);
    const request = (value) => fetch(`${base}/tracking/request`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: json(value) });
    const verify = (value) => fetch(`${base}/tracking/verify`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: json(value) });
    assert.equal((await fetch(`${base}/${code}/tracking`)).status, 403);
    assert.equal((await request({ code, email: 'wrong@example.test' })).status, 201);
    assert.equal((await request({ code: 'ORDMISSING', email })).status, 201);
    assert.equal((await db.query(`SELECT count(*)::int AS count FROM notifications
      WHERE event_key LIKE 'order-tracking:%' AND recipient=$1`, [email])).rows[0].count, 0);
    assert.equal((await request({ code, email })).status, 201);
    const queued = await db.query(`SELECT body FROM notifications WHERE recipient=$1
      AND event_key LIKE 'order-tracking:%' ORDER BY id DESC LIMIT 1`, [email]);
    assert.equal(queued.rowCount, 1);
    const otp = notificationText(queued.rows[0].body).match(/: (\d{6})\./)[1];
    assert.equal((await verify({ code, email, otp: '000000' })).status, 400);
    const confirmed = await verify({ code, email, otp });
    assert.equal(confirmed.status, 201);
    const cookie = (confirmed.headers.get('set-cookie') ?? '').split(';')[0];
    assert.match(cookie, /^ecobike_order_access=/);
    assert.equal((await verify({ code, email, otp })).status, 400);
    const allowed = await fetch(`${base}/${code}/tracking`, { headers: { cookie } });
    assert.equal(allowed.status, 200);
    const detail = await allowed.json();
    assert.equal(detail.code, code);
    assert.equal(detail.status, 'PLACED');
    assert.equal(detail.paymentStatus, 'UNPAID');
    assert.ok(Array.isArray(detail.shipments));
    assert.equal('vehicleUnitId' in detail, false);
    assert.equal((await fetch(`${base}/${otherCode}/tracking`,
      { headers: { cookie } })).status, 403);
    assert.equal((await db.query(`SELECT receiver_email_verified_at IS NOT NULL AS verified
      FROM orders WHERE id=$1`, [order.rows[0].id])).rows[0].verified, true);
    assert.equal((await request({ code, email })).status, 201);
    const capped = await db.query(`UPDATE password_resets SET send_count=(SELECT
      setting_value::int FROM system_settings WHERE setting_key='OTP_MAX_SENDS'),
      last_sent_at=now()-interval '25 hours' WHERE id=(SELECT id FROM password_resets
      WHERE purpose='ORDER_TRACKING' AND subject_id=$1 AND used_at IS NULL
      ORDER BY id DESC LIMIT 1) RETURNING id`, [order.rows[0].id]);
    assert.equal(capped.rowCount, 1);
    assert.equal((await request({ code, email })).status, 201);
    const rotated = await db.query(`SELECT id FROM password_resets WHERE purpose='ORDER_TRACKING'
      AND subject_id=$1 AND used_at IS NULL ORDER BY id DESC LIMIT 1`, [order.rows[0].id]);
    assert.notEqual(rotated.rows[0].id, capped.rows[0].id);
  } finally { await app.close(); }
});

test('UC13 account tracking is restricted to the owning customer', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const username = `tracking_other_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let otherId;
  try {
    const login = async (identifier) => {
      const response = await fetch(`${base}/auth/login`, { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password: 'Demo@1234' }) });
      assert.equal(response.status, 200);
      return (response.headers.get('set-cookie') ?? '').split(';')[0];
    };
    const owner = await login('demo_user');
    const own = await fetch(`${base}/orders/ORD101/tracking`, { headers: { cookie: owner } });
    assert.equal(own.status, 200);
    const detail = await own.json();
    assert.equal(detail.code, 'ORD101');
    assert.ok(Array.isArray(detail.items));
    assert.ok(Array.isArray(detail.shipments));
    assert.equal('vehicleUnitId' in detail, false);
    const fixture = await db.query(`INSERT INTO users(username,email,role_id,status,
      password_hash,verified_at,email_verified_at)
      SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now() FROM users
      WHERE username='demo_user' RETURNING id`, [username, `${username}@example.test`]);
    otherId = fixture.rows[0].id;
    await db.query(`INSERT INTO customers(user_id,full_name,email)
      VALUES ($1,'Other Customer',$2)`, [otherId, `${username}@example.test`]);
    const other = await login(username);
    assert.equal((await fetch(`${base}/orders/ORD101/tracking`,
      { headers: { cookie: other } })).status, 403);
    assert.equal((await fetch(`${base}/orders/ORD101/tracking`)).status, 403);
  } finally {
    if (otherId) await db.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [otherId]);
    await app.close();
  }
});
