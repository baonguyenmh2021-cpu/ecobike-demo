const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { notificationText } = require('../dist/modules/auth/otp-crypto.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Customer profile tests require a local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-otp-secret-of-at-least-32-characters';

test('UC09 profile ownership, CSRF, name edit and verified email transition', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const username = `profile_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const oldEmail = `${username}@example.test`;
  const newEmail = `${username}.new@example.test`;
  let userId;
  try {
    const user = await db.query(`INSERT INTO users(username,email,role_id,status,password_hash,
      verified_at,email_verified_at) SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now()
      FROM users WHERE username='demo_user' RETURNING id`, [username, oldEmail]);
    assert.equal(user.rowCount, 1); userId = user.rows[0].id;
    await db.query(`INSERT INTO customers(user_id,full_name,email,email_verified_at)
      VALUES ($1,'Original Name',$2,now())`, [userId, oldEmail]);
    const login = await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: username, password: 'Demo@1234' }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const me = await fetch(`${base}/auth/me`, { headers: { cookie } });
    const csrf = (await me.json()).csrfToken;
    const profileUrl = `${base}/customers/me`;
    assert.equal((await fetch(profileUrl)).status, 401);
    let profile = await (await fetch(profileUrl, { headers: { cookie } })).json();
    assert.equal(profile.fullName, 'Original Name'); assert.equal(profile.email, oldEmail);
    assert.equal(profile.phone, null);
    assert.equal((await fetch(profileUrl, { method: 'PATCH', headers: { cookie,
      'content-type': 'application/json', 'x-csrf-token': 'bad' },
      body: JSON.stringify({ fullName: 'Updated Name' }) })).status, 403);
    assert.equal((await fetch(profileUrl, { method: 'PATCH', headers: { cookie,
      'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ fullName: 'Updated Name', email: newEmail }) })).status, 400);
    assert.equal((await fetch(profileUrl, { method: 'PATCH', headers: { cookie,
      'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ fullName: 'Updated Name', phone: '123abc' }) })).status, 400);
    const updated = await fetch(profileUrl, { method: 'PATCH', headers: { cookie,
      'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ fullName: 'Updated Name', phone: '0901234567' }) });
    assert.equal(updated.status, 200);
    const updatedJson = await updated.json();
    assert.equal(updatedJson.fullName, 'Updated Name');
    assert.equal(updatedJson.phone, '0901234567');
    const nameOnlyUpdate = await fetch(profileUrl, { method: 'PATCH', headers: { cookie,
      'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ fullName: 'Updated Name 2' }) });
    assert.equal(nameOnlyUpdate.status, 200);
    assert.equal((await nameOnlyUpdate.json()).phone, '0901234567');
    await db.query('UPDATE customers SET phone_verified_at=now() WHERE user_id=$1', [userId]);
    const phoneChanged = await fetch(profileUrl, { method: 'PATCH', headers: { cookie,
      'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ fullName: 'Updated Name', phone: '0907654321' }) });
    assert.equal(phoneChanged.status, 200);
    assert.equal((await phoneChanged.json()).phone, '0907654321');
    const phoneRow = (await db.query('SELECT phone, phone_verified_at FROM customers WHERE user_id=$1', [userId])).rows[0];
    assert.equal(phoneRow.phone, '0907654321');
    assert.equal(phoneRow.phone_verified_at, null);
    const phoneCleared = await fetch(profileUrl, { method: 'PATCH', headers: { cookie,
      'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ fullName: 'Updated Name', phone: '' }) });
    assert.equal(phoneCleared.status, 200);
    assert.equal((await phoneCleared.json()).phone, null);
    assert.equal((await db.query('SELECT phone FROM customers WHERE user_id=$1', [userId])).rows[0].phone, null);
    assert.equal((await db.query('SELECT email FROM users WHERE id=$1', [userId])).rows[0].email, oldEmail);

    const request = await fetch(`${profileUrl}/email-change`, { method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ newEmail }) });
    assert.equal(request.status, 201);
    assert.equal((await request.json()).status, 'VERIFICATION_REQUIRED');
    assert.equal((await db.query('SELECT email FROM users WHERE id=$1', [userId])).rows[0].email, oldEmail);
    const notice = (await db.query(`SELECT body FROM notifications WHERE user_id=$1
      AND event_key LIKE 'contact-verification:%' ORDER BY id DESC LIMIT 1`, [userId])).rows[0];
    assert.ok(notice.body.startsWith('enc:v1:'));
    const code = notificationText(notice.body).match(/\b\d{6}\b/)[0];
    const verify = (value) => fetch(`${profileUrl}/email-change/verify`, { method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ code: value }) });
    assert.equal((await verify(code === '000000' ? '000001' : '000000')).status, 400);
    assert.equal((await db.query('SELECT email FROM users WHERE id=$1', [userId])).rows[0].email, oldEmail);
    assert.equal((await verify(code)).status, 201);
    assert.equal((await verify(code)).status, 400);
    profile = await (await fetch(profileUrl, { headers: { cookie } })).json();
    assert.equal(profile.email, newEmail); assert.equal(profile.fullName, 'Updated Name');
    assert.equal(profile.emailVerified, true);
    assert.equal((await db.query('SELECT email FROM users WHERE id=$1', [userId])).rows[0].email, newEmail);
    assert.equal((await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: oldEmail, password: 'Demo@1234' }) })).status, 401);
    assert.equal((await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: newEmail, password: 'Demo@1234' }) })).status, 200);
  } finally {
    if (userId) await db.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [userId]);
    await app.close();
  }
});

test('UC09 rejects a staff session without customer permission', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const username = `staff_profile_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let userId;
  try {
    const user = await db.query(`INSERT INTO users(username,email,role_id,status,password_hash,
      verified_at,email_verified_at)
      SELECT $1,$2,r.id,'ACTIVE',u.password_hash,now(),now()
      FROM users u CROSS JOIN roles r WHERE u.username='demo_user'
      AND r.code='SALES_STAFF' RETURNING id`, [username, `${username}@example.test`]);
    assert.equal(user.rowCount, 1); userId = user.rows[0].id;
    const login = await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: username, password: 'Demo@1234' }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const me = await fetch(`${base}/auth/me`, { headers: { cookie } });
    const csrf = (await me.json()).csrfToken;
    assert.equal((await fetch(`${base}/customers/me`, { headers: { cookie } })).status, 403);
    assert.equal((await fetch(`${base}/customers/me`, { method: 'PATCH',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ fullName: 'Unauthorized' }) })).status, 403);
  } finally {
    if (userId) await db.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [userId]);
    await app.close();
  }
});
