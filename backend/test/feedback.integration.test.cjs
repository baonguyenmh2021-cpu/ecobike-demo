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
  throw new Error('Feedback tests require local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-feedback-secret-of-at-least-32-characters';

test('UC19 guest feedback requires verified order and writes message, SLA and notice once', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const email = `feedback_${randomUUID().slice(0, 8)}@example.test`;
  try {
    const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_email,subtotal,total_amount,placed_at,fulfillment_method)
      VALUES ($1,'ONLINE','PLACED','UNPAID','Guest Feedback',$2,100,100,now(),'PICKUP')
      RETURNING id`, [code, email]);
    const send = (cookie, token, content = 'Cần hỗ trợ với đơn hàng này') =>
      fetch(`${base}/feedback`, { method: 'POST', headers: {
        'content-type': 'application/json', ...(cookie ? { cookie } : {}),
        ...(token ? { 'x-csrf-token': token } : {}) },
      body: JSON.stringify({ orderCode: code, type: 'COMPLAINT', content }) });
    assert.equal((await send(null, null)).status, 403);
    assert.equal((await db.query('SELECT count(*)::int AS count FROM feedbacks WHERE order_id=$1',
      [order.rows[0].id])).rows[0].count, 0);
    const request = await fetch(`${base}/orders/tracking/request`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, email }) });
    assert.equal(request.status, 201);
    const notice = await db.query(`SELECT body FROM notifications WHERE recipient=$1
      AND event_key LIKE 'order-tracking:%' ORDER BY id DESC LIMIT 1`, [email]);
    const otp = notificationText(notice.rows[0].body).match(/: (\d{6})\./)[1];
    const verified = await fetch(`${base}/orders/tracking/verify`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, email, otp }) });
    assert.equal(verified.status, 201);
    const cookie = (verified.headers.get('set-cookie') ?? '').split(';')[0];
    const detail = await (await fetch(`${base}/orders/${code}/tracking`,
      { headers: { cookie } })).json();
    assert.match(detail.feedbackToken, /^[A-Za-z0-9_-]+$/);
    assert.equal((await send(cookie, 'wrong')).status, 403);
    assert.equal((await send(cookie, detail.feedbackToken, '   empty  ')).status, 400);
    const response = await send(cookie, detail.feedbackToken);
    assert.equal(response.status, 201);
    const created = await response.json();
    assert.match(created.code, /^FB\d+$/);
    assert.equal(created.status, 'OPEN');
    const feedbackId = created.code.slice(2);
    assert.equal((await fetch(`${base}/feedback/${feedbackId}`)).status, 403);
    const historyResponse = await fetch(`${base}/feedback/${feedbackId}`,
      { headers: { cookie } });
    assert.equal(historyResponse.status, 200);
    const history = await historyResponse.json();
    assert.equal(history.orderCode, code);
    assert.equal(history.messages.length, 1);
    const rows = await db.query(`SELECT f.id,f.feedback_type,f.status,f.due_at,
      m.message FROM feedbacks f JOIN feedback_messages m ON m.feedback_id=f.id
      WHERE f.order_id=$1`, [order.rows[0].id]);
    assert.equal(rows.rowCount, 1);
    assert.equal(rows.rows[0].feedback_type, 'COMPLAINT');
    assert.equal(rows.rows[0].message, 'Cần hỗ trợ với đơn hàng này');
    assert.ok(new Date(rows.rows[0].due_at).getTime() > Date.now());
    const confirmation = await db.query(`SELECT body FROM notifications
      WHERE event_key=$1`, [`feedback-created:${rows.rows[0].id}`]);
    assert.equal(confirmation.rowCount, 1);
    assert.match(confirmation.rows[0].body, /^enc:v1:/);
  } finally { await app.close(); }
});

test('UC19 account can submit only for owned order', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    const login = await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: 'demo_user', password: 'Demo@1234' }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const detail = await (await fetch(`${base}/orders/ORD101/tracking`,
      { headers: { cookie } })).json();
    const send = (orderCode, token) => fetch(`${base}/feedback`, { method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': token },
      body: JSON.stringify({ orderCode, type: 'FEEDBACK',
        content: 'Tôi cần hỗ trợ về thông tin đơn này' }) });
    assert.equal((await send('ORD102', detail.feedbackToken)).status, 403);
    const response = await send('ORD101', detail.feedbackToken);
    assert.equal(response.status, 201);
    const created = await response.json();
    const feedbackId = created.code.slice(2);
    const row = await db.query(`SELECT f.customer_id,m.actor_id FROM feedbacks f JOIN
      feedback_messages m ON m.feedback_id=f.id WHERE f.id=$1`, [feedbackId]);
    assert.equal(row.rowCount, 1);
    assert.ok(row.rows[0].customer_id);
    assert.ok(row.rows[0].actor_id);
  } finally { await app.close(); }
});
