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
  throw new Error('Password recovery tests require a local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-otp-secret-of-at-least-32-characters';

test('UC08 request is generic; valid OTP resets password and revokes sessions', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/auth`;
  const username = `reset_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const email = `${username}@example.test`;
  const post = (path, body) => fetch(`${base}/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  let userId;
  try {
    const user = await db.query(`INSERT INTO users(username,email,role_id,status,password_hash,
      verified_at,email_verified_at)
      SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now() FROM users
      WHERE username='demo_user' RETURNING id`, [username, email]);
    assert.equal(user.rowCount, 1); userId = user.rows[0].id;
    const oldLogin = await post('login', { identifier: username, password: 'Demo@1234' });
    assert.equal(oldLogin.status, 200);
    const cookie = (oldLogin.headers.get('set-cookie') ?? '').split(';')[0];
    const absent = await post('request-password-reset', { email: 'absent@example.test' });
    assert.equal(absent.status, 200);
    const requested = await post('request-password-reset', { email });
    assert.equal(requested.status, 200);
    assert.deepEqual(await requested.json(), await absent.json());
    const challenge = (await db.query(`SELECT id,token_hash,send_count FROM password_resets
      WHERE user_id=$1 AND purpose='RESET_PASSWORD'`, [userId])).rows[0];
    assert.match(challenge.token_hash, /^[a-f0-9]{64}$/);
    const notice = (await db.query(`SELECT body FROM notifications WHERE user_id=$1
      AND event_key LIKE 'password-reset:%'`, [userId])).rows[0];
    assert.ok(notice.body.startsWith('enc:v1:'));
    const code = notificationText(notice.body).match(/\b\d{6}\b/)[0];
    assert.ok(!notice.body.includes(code));
    const bad = '000000' === code ? '000001' : '000000';
    const input = { email, code, newPassword: 'Reset@12345', confirmPassword: 'Reset@12345' };
    assert.equal((await post('reset-password', { ...input, code: bad })).status, 400);
    assert.equal((await db.query('SELECT attempts FROM password_resets WHERE id=$1', [challenge.id])).rows[0].attempts, 1);
    assert.equal((await post('reset-password', input)).status, 200);
    assert.equal((await post('reset-password', input)).status, 400);
    assert.ok((await db.query('SELECT used_at FROM password_resets WHERE id=$1', [challenge.id])).rows[0].used_at);
    assert.equal((await fetch(`${base}/me`, { headers: { cookie } })).status, 401);
    assert.equal((await post('login', { identifier: username, password: 'Demo@1234' })).status, 401);
    assert.equal((await post('login', { identifier: username, password: input.newPassword })).status, 200);
  } finally {
    if (userId) await db.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [userId]);
    await app.close();
  }
});

test('UC08 locked or unverified accounts receive no reset challenge', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/auth`;
  const username = `locked_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const email = `${username}@example.test`;
  try {
    const user = await db.query(`INSERT INTO users(username,email,role_id,status,password_hash,
      verified_at,email_verified_at)
      SELECT $1,$2,role_id,'LOCKED',password_hash,now(),now() FROM users
      WHERE username='demo_user' RETURNING id`, [username, email]);
    assert.equal(user.rowCount, 1);
    const response = await fetch(`${base}/request-password-reset`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }),
    });
    assert.equal(response.status, 200);
    assert.equal((await db.query(`SELECT count(*)::int AS count FROM password_resets
      WHERE user_id=$1 AND purpose='RESET_PASSWORD'`, [user.rows[0].id])).rows[0].count, 0);
    assert.equal((await db.query('SELECT status FROM users WHERE id=$1', [user.rows[0].id])).rows[0].status, 'LOCKED');
  } finally { await app.close(); }
});
