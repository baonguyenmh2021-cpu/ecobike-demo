const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Deployment integration test requires a local ecobike_test_codex_* database');
}

test('explicit CORS allowlist and cross-site production cookie', async () => {
  const prior = { origins: process.env.FRONTEND_ORIGINS,
    nodeEnv: process.env.NODE_ENV, sameSite: process.env.COOKIE_SAME_SITE };
  process.env.FRONTEND_ORIGINS = 'https://shop.example.test';
  process.env.NODE_ENV = 'production';
  process.env.COOKIE_SAME_SITE = 'none';
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  try {
    configureHttpApp(app); await listenHttp(app);
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
    const allowed = await fetch(`${base}/health`, {
      headers: { origin: 'https://shop.example.test' },
    });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://shop.example.test');
    assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');
    const disallowed = await fetch(`${base}/health`, {
      headers: { origin: 'https://other.example.test' },
    });
    assert.equal(disallowed.headers.get('access-control-allow-origin'), null);
    const preflight = await fetch(`${base}/auth/change-password`, {
      method: 'OPTIONS', headers: { origin: 'https://shop.example.test',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-csrf-token' },
    });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /X-CSRF-Token/i);
    const login = await fetch(`${base}/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json',
        origin: 'https://shop.example.test' },
      body: JSON.stringify({ identifier: 'demo_user', password: 'Demo@1234' }),
    });
    assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie') ?? '', /SameSite=None/i);
    assert.match(login.headers.get('set-cookie') ?? '', /Secure/);
  } finally {
    await app.close();
    for (const [key, value] of Object.entries({ FRONTEND_ORIGINS: prior.origins,
      NODE_ENV: prior.nodeEnv, COOKIE_SAME_SITE: prior.sameSite })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
