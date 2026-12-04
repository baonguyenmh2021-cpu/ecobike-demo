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
  throw new Error('Order history tests require local ecobike_test_codex_* database');
}

test('UC16 history is paged, filtered and strictly scoped to customer session', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  let id;
  try {
    const login = await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: 'demo_user', password: 'Demo@1234' }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const endpoint = `${base}/customers/me/orders`;
    assert.equal((await fetch(endpoint)).status, 401);
    const customer = await db.query(`SELECT c.id FROM customers c JOIN users u ON
      u.id=c.user_id WHERE u.username='demo_user'`);
    const inserted = await db.query(`INSERT INTO orders(code,customer_id,channel,status,
      payment_status,receiver_name,subtotal,total_amount,placed_at,fulfillment_method)
      VALUES ($1,$2,'ONLINE','PLACED','UNPAID','History Customer',100,100,
        now(),'PICKUP') RETURNING id`, [code, customer.rows[0].id]);
    id = inserted.rows[0].id;
    const response = await fetch(endpoint, { headers: { cookie } });
    assert.equal(response.status, 200);
    const history = await response.json();
    assert.ok(history.orders.some((order) => order.code === code));
    assert.equal(history.pageSize, 20);
    assert.equal((await fetch(`${endpoint}?month=2020-01`,
      { headers: { cookie } })).status, 200);
    const empty = await (await fetch(`${endpoint}?month=2020-01`,
      { headers: { cookie } })).json();
    assert.equal(empty.total, 0);
    assert.deepEqual(empty.orders, []);
    assert.equal((await fetch(`${endpoint}?page=0`, { headers: { cookie } })).status, 400);
    assert.equal((await fetch(`${endpoint}?month=2026-13`, { headers: { cookie } })).status, 400);
    const other = await db.query(`SELECT code FROM orders WHERE customer_id IS NULL LIMIT 1`);
    if (other.rows[0]) assert.ok(!history.orders.some((row) => row.code === other.rows[0].code));
  } finally {
    if (id) await db.query('DELETE FROM orders WHERE id=$1', [id]);
    await app.close();
  }
});
