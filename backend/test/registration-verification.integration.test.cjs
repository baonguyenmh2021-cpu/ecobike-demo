const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { notificationText } = require('../dist/modules/auth/otp-crypto.js');
const { NotificationDeliveryService } = require('../dist/modules/notifications/notification-delivery.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Registration tests require a local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-otp-secret-of-at-least-32-characters';

test('UC06/07 register pending, enforce attempts, verify once and then login', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/auth`;
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const username = `reg_${suffix}`;
  const email = `${username}@example.test`;
  const post = (path, body) => fetch(`${base}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const input = { username, email, fullName: 'Test Customer',
      password: 'Secure@12345', confirmPassword: 'Secure@12345' };
    assert.equal((await post('register', { ...input, confirmPassword: 'mismatch' })).status, 400);
    assert.equal((await post('register', { ...input, password: 'weakpass', confirmPassword: 'weakpass' })).status, 400);
    const created = await post('register', input);
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { status: 'VERIFICATION_REQUIRED' });
    assert.equal(created.headers.get('set-cookie'), null);
    const duplicate = await post('register', input);
    assert.equal(duplicate.status, 201);
    assert.deepEqual(await duplicate.json(), { status: 'VERIFICATION_REQUIRED' });
    const user = (await db.query('SELECT id,status,email_verified_at FROM users WHERE username=$1', [username])).rows[0];
    assert.equal(user.status, 'PENDING_VERIFICATION');
    assert.equal(user.email_verified_at, null);
    assert.equal((await db.query('SELECT count(*)::int AS count FROM customers WHERE user_id=$1', [user.id])).rows[0].count, 1);
    const pendingLogin = await post('login', { identifier: username, password: input.password });
    assert.equal(pendingLogin.status, 401);
    assert.equal(pendingLogin.headers.get('set-cookie'), null);
    const challenge = (await db.query(`SELECT id,token_hash FROM password_resets
      WHERE user_id=$1 AND purpose='VERIFY_ACCOUNT'`, [user.id])).rows[0];
    assert.match(challenge.token_hash, /^[a-f0-9]{64}$/);
    const notice = (await db.query(`SELECT body,event_key FROM notifications WHERE user_id=$1
      AND event_key LIKE 'account-verification:%'`, [user.id])).rows[0];
    assert.ok(notice.body.startsWith('enc:v1:'));
    const code = notificationText(notice.body).match(/\b\d{6}\b/)[0];
    assert.ok(!notice.body.includes(code));
    assert.ok(!challenge.token_hash.includes(code));
    const sent = [];
    assert.equal(await new NotificationDeliveryService(db, {
      send: async (mail) => { sent.push(mail); },
    }).processOne(notice.event_key), true);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].text.includes(code));
    assert.equal(sent[0].to, email);
    assert.equal((await db.query('SELECT status FROM notifications WHERE event_key=$1',
      [notice.event_key])).rows[0].status, 'SENT');
    assert.equal((await post('verify', { email, code: '000000' === code ? '000001' : '000000' })).status, 400);
    assert.equal((await db.query('SELECT attempts FROM password_resets WHERE id=$1', [challenge.id])).rows[0].attempts, 1);
    const concurrent = await Promise.all([
      post('verify', { email, code }), post('verify', { email, code }),
    ]);
    assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 400]);
    assert.equal((await post('verify', { email, code })).status, 400);
    const verified = (await db.query('SELECT status,email_verified_at FROM users WHERE id=$1', [user.id])).rows[0];
    assert.equal(verified.status, 'ACTIVE'); assert.ok(verified.email_verified_at);
    const used = (await db.query('SELECT used_at FROM password_resets WHERE id=$1', [challenge.id])).rows[0];
    assert.ok(used.used_at);
    const login = await post('login', { identifier: username, password: input.password });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).sessionScope, 'FULL');
  } finally { await app.close(); }
});

test('UC07 expired and exhausted challenges cannot activate pending users', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/auth`;
  const username = `reg_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const email = `${username}@example.test`;
  const post = (path, body) => fetch(`${base}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    assert.equal((await post('register', { username, email, fullName: 'Expiry Customer',
      password: 'Secure@12345', confirmPassword: 'Secure@12345' })).status, 201);
    const challenge = (await db.query(`SELECT p.id,n.body FROM password_resets p
      JOIN notifications n ON n.user_id=p.user_id
      WHERE p.recipient=$1 AND p.purpose='VERIFY_ACCOUNT' ORDER BY n.id DESC LIMIT 1`, [email])).rows[0];
    const code = notificationText(challenge.body).match(/\b\d{6}\b/)[0];
    await db.query(`UPDATE password_resets SET created_at=now()-interval '10 minutes',
      expires_at=now()-interval '1 second'
      WHERE id=$1`, [challenge.id]);
    assert.equal((await post('verify', { email, code })).status, 400);
    await db.query(`UPDATE password_resets SET expires_at=now()+interval '5 minutes',attempts=5
      WHERE id=$1`, [challenge.id]);
    assert.equal((await post('verify', { email, code })).status, 400);
    assert.equal((await db.query('SELECT status FROM users WHERE email=$1', [email])).rows[0].status,
      'PENDING_VERIFICATION');
  } finally { await app.close(); }
});

test('UC07 resend rotates code, applies cooldown and send cap', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/auth`;
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const username = `reg_${suffix}`; const email = `${username}@example.test`;
  const post = (path, body) => fetch(`${base}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    assert.equal((await post('register', { username, email, fullName: 'Another Customer',
      password: 'Secure@12345', confirmPassword: 'Secure@12345' })).status, 201);
    const user = (await db.query('SELECT id FROM users WHERE username=$1', [username])).rows[0];
    const challenge = (await db.query(`SELECT id,token_hash FROM password_resets
      WHERE user_id=$1 AND purpose='VERIFY_ACCOUNT'`, [user.id])).rows[0];
    const originalHash = challenge.token_hash;
    assert.equal((await post('resend-verification', { email })).status, 200);
    assert.equal((await db.query('SELECT send_count FROM password_resets WHERE id=$1', [challenge.id])).rows[0].send_count, 1);
    await db.query(`UPDATE password_resets SET last_sent_at=now()-interval '61 seconds' WHERE id=$1`, [challenge.id]);
    assert.equal((await post('resend-verification', { email })).status, 200);
    let state = (await db.query('SELECT token_hash,send_count FROM password_resets WHERE id=$1', [challenge.id])).rows[0];
    assert.equal(state.send_count, 2); assert.notEqual(state.token_hash, originalHash);
    const notices = (await db.query(`SELECT status,body FROM notifications WHERE user_id=$1
      AND event_key LIKE 'account-verification:%' ORDER BY id`, [user.id])).rows;
    assert.equal(notices.length, 2); assert.equal(notices[0].status, 'CANCELLED');
    const oldCode = notificationText(notices[0].body).match(/\b\d{6}\b/)[0];
    assert.equal((await post('verify', { email, code: oldCode })).status, 400);
    await db.query(`UPDATE password_resets SET last_sent_at=now()-interval '61 seconds' WHERE id=$1`, [challenge.id]);
    assert.equal((await post('resend-verification', { email })).status, 200);
    state = (await db.query('SELECT send_count FROM password_resets WHERE id=$1', [challenge.id])).rows[0];
    assert.equal(state.send_count, 3);
    await db.query(`UPDATE password_resets SET last_sent_at=now()-interval '61 seconds' WHERE id=$1`, [challenge.id]);
    assert.equal((await post('resend-verification', { email })).status, 200);
    assert.equal((await db.query('SELECT send_count FROM password_resets WHERE id=$1', [challenge.id])).rows[0].send_count, 3);
    assert.deepEqual(await (await post('resend-verification', { email: 'absent@example.test' })).json(),
      { status: 'VERIFICATION_REQUIRED' });
  } finally { await app.close(); }
});
