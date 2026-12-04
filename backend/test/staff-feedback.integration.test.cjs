const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Staff feedback tests require local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-staff-feedback-secret-of-32-characters';

test('UC49 manager assigns, replies and resolves only after a result', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    const created = await db.query(`INSERT INTO feedbacks(customer_id,order_id,
      feedback_type,status,due_at,content,priority)
      SELECT o.customer_id,o.id,'COMPLAINT','OPEN',now()+interval '48 hours',
      'Need manager help','NORMAL' FROM orders o WHERE o.code='ORD101' RETURNING id`);
    const id = created.rows[0].id;
    await db.query(`INSERT INTO feedback_messages(feedback_id,message)
      VALUES ($1,'Need manager help')`, [id]);
    const url = `${base}/staff/feedback/${id}`;
    const login = async (identifier) => {
      const response = await fetch(`${base}/auth/login`, { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password: 'Demo@1234' }) });
      assert.equal(response.status, 200);
      return (response.headers.get('set-cookie') ?? '').split(';')[0];
    };
    assert.equal((await fetch(url)).status, 401);
    const customerCookie = await login('demo_user');
    assert.equal((await fetch(url, { headers: { cookie: customerCookie } })).status, 403);
    const cookie = await login('demo_manager');
    const me = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
    assert.ok(me.permissions.includes('UC49'));
    const assignees = await (await fetch(`${base}/staff/feedback/assignees`,
      { headers: { cookie } })).json();
    assert.ok(assignees.employees.some((employee) => employee.id === '5'));
    const post = (action, body, csrf = me.csrfToken) => fetch(`${url}/${action}`, {
      method: 'POST', headers: { cookie, 'content-type': 'application/json',
        'x-csrf-token': csrf }, body: JSON.stringify(body),
    });
    const listing = await (await fetch(`${base}/staff/feedback?status=OPEN`,
      { headers: { cookie } })).json();
    assert.ok(listing.feedback.some((row) => row.id === id));
    assert.equal((await post('assign', { employeeId: '5' }, 'bad')).status, 403);
    assert.equal((await post('assign', { employeeId: '999999' })).status, 400);
    assert.equal((await post('assign', { employeeId: '1' })).status, 400);
    assert.equal((await post('resolve', { outcome: 'The issue was fully resolved.' })).status, 409);
    assert.equal((await post('assign', { employeeId: '5' })).status, 201);
    assert.equal((await post('resolve', { outcome: 'The issue was fully resolved.' })).status, 409);
    assert.equal((await post('messages', { message: 'short' })).status, 400);
    assert.equal((await post('messages', { message: 'We checked the order and will help.' })).status, 201);
    const resolved = await post('resolve', { outcome: 'The order question has been answered.' });
    assert.equal(resolved.status, 201);
    assert.equal((await resolved.json()).status, 'RESOLVED');
    assert.equal((await (await post('resolve', { outcome: 'The order question has been answered.' })).json()).changed, false);
    assert.equal((await post('messages', { message: 'Another reply after closure.' })).status, 409);
    const detail = await (await fetch(url, { headers: { cookie } })).json();
    assert.equal(detail.status, 'RESOLVED');
    assert.equal(detail.messages.length, 3);
    assert.ok(detail.resolvedAt);
  } finally { await app.close(); }
});
