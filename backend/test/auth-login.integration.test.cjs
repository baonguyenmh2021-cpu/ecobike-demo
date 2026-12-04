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
  throw new Error('Auth integration test requires a local ecobike_test_codex_* database');
}

test('UC01 login creates an opaque session and blocks repeated failures', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app);
  await listenHttp(app);
  const database = app.get(DatabaseService);
  const username = `test_login_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  let id;

  try {
    const fixture = await database.query(`
      INSERT INTO users(username,email,role_id,status,password_hash,verified_at)
      SELECT $1,$2,role_id,'ACTIVE',password_hash,now()
      FROM users WHERE username='demo_user'
      RETURNING id
    `, [username, `${username}@example.test`]);
    assert.equal(fixture.rowCount, 1);
    id = fixture.rows[0].id;
    const port = app.getHttpServer().address().port;
    const url = `http://127.0.0.1:${port}/api/auth/login`;
    const post = (identifier, password) => fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });

    const invalid = await post(username, 'wrong');
    assert.equal(invalid.status, 401);
    assert.equal(invalid.headers.get('set-cookie'), null);

    const valid = await post(username, 'Demo@1234');
    assert.equal(valid.status, 200);
    const body = await valid.json();
    assert.equal(body.sessionScope, 'FULL');
    assert.equal(body.user.username, username);
    assert.equal(JSON.stringify(body).includes('Demo@1234'), false);
    assert.match(valid.headers.get('set-cookie') ?? '', /ecobike_session=.*HttpOnly/);
    const session = await database.query(`
      SELECT session_scope,session_token_hash FROM auth_sessions WHERE user_id=$1
    `, [id]);
    assert.equal(session.rowCount, 1);
    assert.equal(session.rows[0].session_scope, 'FULL');
    assert.equal(session.rows[0].session_token_hash.length, 64);

    const cookie = (valid.headers.get('set-cookie') ?? '').split(';')[0];
    const meUrl = `http://127.0.0.1:${port}/api/auth/me`;
    const logoutUrl = `http://127.0.0.1:${port}/api/auth/logout`;
    const me = await fetch(meUrl, { headers: { cookie } });
    assert.equal(me.status, 200);
    const sessionBody = await me.json();
    const csrfToken = sessionBody.csrfToken;
    assert.equal(typeof csrfToken, 'string');
    assert.ok(sessionBody.permissions.includes('UC02'));
    assert.ok(sessionBody.permissions.includes('UC03'));
    assert.ok(sessionBody.permissions.includes('UC09'));
    const secondLogin = await post(username, 'Demo@1234');
    assert.equal(secondLogin.status, 200);
    const secondCookie = (secondLogin.headers.get('set-cookie') ?? '').split(';')[0];
    const badCsrf = await fetch(logoutUrl, {
      method: 'POST', headers: { cookie, 'x-csrf-token': 'invalid' },
    });
    assert.equal(badCsrf.status, 403);
    assert.equal((await fetch(meUrl, { headers: { cookie } })).status, 200);
    const logout = await fetch(logoutUrl, {
      method: 'POST', headers: { cookie, 'x-csrf-token': csrfToken },
    });
    assert.equal(logout.status, 204);
    assert.equal((await fetch(meUrl, { headers: { cookie } })).status, 401);
    assert.equal((await fetch(meUrl, { headers: { cookie: secondCookie } })).status, 401);
    assert.equal((await fetch(logoutUrl, { method: 'POST' })).status, 204);

    for (let i = 0; i < 5; i += 1) {
      const response = await post(username, 'wrong');
      assert.equal(response.status, 401);
    }
    const blocked = await post(username, 'Demo@1234');
    assert.equal(blocked.status, 429);
    const state = await database.query(`
      SELECT failed_login_attempts,login_blocked_until FROM users WHERE id=$1
    `, [id]);
    assert.equal(state.rows[0].failed_login_attempts, 5);
    assert.ok(state.rows[0].login_blocked_until > new Date());
  } finally {
    if (id) {
      // The schema makes audit logs immutable. Preserve the test fixture and
      // its audit trail in this disposable test database; revoke its session.
      await database.query(`
        UPDATE auth_sessions SET revoked_at=now()
        WHERE user_id=$1 AND revoked_at IS NULL
      `, [id]);
    }
    await app.close();
  }
});

test('UC03 password change revokes sessions and queues a verified-email notice', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app);
  await listenHttp(app);
  const database = app.get(DatabaseService);
  const username = `test_password_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const port = app.getHttpServer().address().port;
  const base = `http://127.0.0.1:${port}/api/auth`;
  let id;
  try {
    const fixture = await database.query(`
      INSERT INTO users(username,email,role_id,status,password_hash,verified_at,
        email_verified_at,must_change_password,temporary_password_expires_at)
      SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now(),true,
        now()+interval '1 hour'
      FROM users WHERE username='demo_user' RETURNING id
    `, [username, `${username}@example.test`]);
    assert.equal(fixture.rowCount, 1);
    id = fixture.rows[0].id;
    const login = (password) => fetch(`${base}/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: username, password }),
    });
    const first = await login('Demo@1234');
    const second = await login('Demo@1234');
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal((await first.json()).sessionScope, 'PASSWORD_CHANGE_ONLY');
    const cookie = (first.headers.get('set-cookie') ?? '').split(';')[0];
    const otherCookie = (second.headers.get('set-cookie') ?? '').split(';')[0];
    const me = await fetch(`${base}/me`, { headers: { cookie } });
    const limited = await me.json();
    const csrfToken = limited.csrfToken;
    assert.deepEqual(limited.permissions, ['UC02', 'UC03']);
    const change = (body, csrf = csrfToken) => fetch(`${base}/change-password`, {
      method: 'POST',
      headers: { cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const input = { currentPassword: 'Demo@1234',
      newPassword: 'Changed@12345', confirmPassword: 'Changed@12345' };
    assert.equal((await change({ ...input, confirmPassword: 'Different@123' })).status, 400);
    assert.equal((await change(input, 'bad')).status, 403);
    assert.equal((await change({ ...input, currentPassword: 'wrong' })).status, 400);
    assert.equal((await fetch(`${base}/me`, { headers: { cookie } })).status, 200);
    const changed = await change(input);
    assert.equal(changed.status, 200);
    assert.equal((await changed.json()).reauthenticationRequired, true);
    assert.equal((await fetch(`${base}/me`, { headers: { cookie } })).status, 401);
    assert.equal((await fetch(`${base}/me`, { headers: { cookie: otherCookie } })).status, 401);
    assert.equal((await login('Demo@1234')).status, 401);
    assert.equal((await login('Changed@12345')).status, 200);
    const notices = await database.query(`
      SELECT channel,status FROM notifications WHERE user_id=$1 AND title='Mật khẩu EcoBike đã thay đổi'
    `, [id]);
    assert.equal(notices.rowCount, 1);
    assert.equal(notices.rows[0].status, 'PENDING');
    const state = await database.query(`
      SELECT must_change_password,failed_login_attempts FROM users WHERE id=$1
    `, [id]);
    assert.equal(state.rows[0].must_change_password, false);
  } finally {
    if (id) await database.query(`
      UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL
    `, [id]);
    await app.close();
  }
});
