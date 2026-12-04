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
  throw new Error('Staff customer tests require a local ecobike_test_codex_* database');
}

test('UC24 staff creates and edits a guest without merging by unverified phone', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const username = `staff_cust_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let staffId;
  try {
    const staff = await db.query(`INSERT INTO users(username,email,role_id,status,password_hash,
      verified_at,email_verified_at)
      SELECT $1,$2,r.id,'ACTIVE',u.password_hash,now(),now()
      FROM users u CROSS JOIN roles r WHERE u.username='demo_user'
      AND r.code='SALES_STAFF' RETURNING id`, [username, `${username}@example.test`]);
    assert.equal(staff.rowCount, 1); staffId = staff.rows[0].id;
    const login = await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: username, password: 'Demo@1234' }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const me = await fetch(`${base}/auth/me`, { headers: { cookie } });
    const csrf = (await me.json()).csrfToken;
    const url = `${base}/staff/customers`;
    assert.equal((await fetch(url)).status, 401);
    const post = (body, csrfValue = csrf, key = randomUUID()) => fetch(url, { method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrfValue,
        'idempotency-key': key },
      body: JSON.stringify(body) });
    const input = { fullName: 'Guest Customer', phone: '0900000001',
      email: '', reason: 'Customer confirmed details at the sales counter.' };
    assert.equal((await post(input, 'invalid')).status, 403);
    assert.equal((await post({ ...input, reason: '' })).status, 400);
    const requestKey = randomUUID();
    const created = await post(input, csrf, requestKey);
    assert.equal(created.status, 201);
    const guest = await created.json();
    const retries = await Promise.all([post(input, csrf, requestKey),
      post(input, csrf, requestKey)]);
    assert.deepEqual(retries.map((response) => response.status), [201, 201]);
    assert.ok((await Promise.all(retries.map((response) => response.json())))
      .every((response) => response.id === guest.id));
    assert.equal((await post({ ...input, fullName: 'Different Guest' }, csrf,
      requestKey)).status, 409);
    const createAudit = await db.query(`SELECT count(*)::int AS count FROM audit_logs
      WHERE user_id=$1 AND action='GUEST_CUSTOMER_CREATED'
      AND after_json->>'idempotencyKey'=$2`, [staffId, requestKey]);
    assert.equal(createAudit.rows[0].count, 1);
    assert.equal(guest.kind, 'GUEST');
    assert.equal(guest.phone, '0900000001');
    const row = (await db.query('SELECT user_id FROM customers WHERE id=$1', [guest.id])).rows[0];
    assert.equal(row.user_id, null);
    const samePhone = await db.query('SELECT count(*)::int AS count FROM customers WHERE phone=$1',
      ['0900000001']);
    assert.ok(samePhone.rows[0].count >= 2);
    const list = await (await fetch(`${url}?q=Guest%20Customer&limit=10`,
      { headers: { cookie } })).json();
    assert.ok(list.items.some((item) => item.id === guest.id));
    assert.equal(list.meta.limit, 10);
    assert.equal((await fetch(`${url}?limit=0`, { headers: { cookie } })).status, 400);
    assert.equal((await fetch(`${url}/${guest.id}`, { headers: { cookie } })).status, 200);
    const patch = (id, body) => fetch(`${url}/${id}`, { method: 'PATCH',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify(body) });
    const updated = await patch(guest.id, { fullName: 'Updated Guest',
      phone: '0911111111', email: 'guest@example.test',
      reason: 'Customer confirmed new contact details at the counter.' });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).fullName, 'Updated Guest');
    assert.equal((await patch('1', { ...input, fullName: 'Overwrite Account' })).status, 403);
    const audit = await db.query(`SELECT action,after_json FROM audit_logs WHERE entity='customers'
      AND entity_id=$1 AND action='GUEST_CUSTOMER_UPDATED'`, [guest.id]);
    assert.equal(audit.rowCount, 1);
    assert.ok(audit.rows[0].after_json.reason.includes('Customer confirmed'));
  } finally {
    if (staffId) await db.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [staffId]);
    await app.close();
  }
});
