import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { Pool } from 'pg';
import { auditAccessibility } from './helpers/accessibility';

const { notificationText } = createRequire(import.meta.url)('../../../backend/dist/modules/auth/otp-crypto');

function monitor(page: Page) {
  const errors: string[] = [];
  let expected: { pattern: RegExp; method: string; kind: number | 'abort'; seen: number } | null = null;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (r) => {
    if (expected?.kind === 'abort' && expected.method === r.method() && expected.pattern.test(r.url())) { expected.seen++; return; }
    errors.push(`network: ${r.url()}`);
  });
  page.on('response', (r) => {
    if (r.status() < 400) return;
    if (expected?.kind === r.status() && expected.method === r.request().method() && expected.pattern.test(r.url())) { expected.seen++; return; }
    errors.push(`http ${r.status()}: ${r.url()}`);
  });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (expected && expected.pattern.test(m.location().url) && (expected.kind === 'abort'
      ? m.text().includes('net::ERR_FAILED') : m.text().includes(`status of ${expected.kind}`))) return;
    errors.push(`console: ${m.text()}`);
  });
  return {
    errors,
    async step(kind: number | 'abort', method: string, pattern: RegExp, action: () => Promise<void>) {
      const rule = { kind, method, pattern, seen: 0 }; expected = rule;
      try { await action(); expect(rule.seen).toBe(1); }
      finally { expected = null; }
    },
  };
}

async function poolFor(page: Page) {
  const database = process.env.DB_NAME ?? '', host = process.env.DB_HOST ?? '';
  expect(database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['127.0.0.1', 'localhost']).toContain(host);
  expect((process.env.OTP_SECRET ?? '').length >= 32).toBe(true);
  for (const key of ['PRICING_WORKER_ENABLED', 'INVENTORY_ALERT_WORKER_ENABLED', 'NOTIFICATION_WORKER_ENABLED', 'HOLD_SWEEP_ENABLED']) expect(process.env[key]).toBe('false');
  expect((await (await page.request.get('/api/health/database')).json()).database.database).toBe(database);
  const pool = new Pool({ host, database, port: Number(process.env.DB_PORT ?? 5432), user: process.env.DB_USER, password: process.env.DB_PASSWORD });
  expect((await pool.query('SELECT current_database() AS name')).rows[0].name).toBe(database);
  return pool;
}

async function seedIdentity(pool: Pool, username: string, actor = 'demo_user') {
  const client = await pool.connect();
  try {
    expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);
    await client.query('BEGIN');
    const id = (await client.query(`INSERT INTO users(username,email,password_hash,role_id,status,verified_at,email_verified_at)
      SELECT $1,$2,password_hash,role_id,'ACTIVE',now(),now() FROM users WHERE username=$3 RETURNING id`, [username, `${username}@example.test`, actor])).rows[0]?.id;
    expect(Boolean(id)).toBe(true);
    if (actor === 'demo_user') await client.query(`INSERT INTO customers(user_id,full_name,email,email_verified_at)
      VALUES($1,'Network test customer',$2,now())`, [id, `${username}@example.test`]);
    await client.query('COMMIT');
    return String(id);
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

async function codeFor(pool: Pool, id: string, prefix: string) {
  const body = (await pool.query(`SELECT n.body FROM notifications n WHERE n.user_id=$1 AND n.event_key LIKE $2 ORDER BY n.id DESC LIMIT 1`, [id, prefix])).rows[0]?.body;
  if (!body) throw new Error('Missing isolated test outbox entry');
  const code = notificationText(body).match(/\b\d{6}\b/)?.[0];
  expect(Boolean(code && /^\d{6}$/.test(code))).toBe(true);
  return code as string;
}

// The server really commits before the browser response is deliberately lost.
async function loseCommittedResponse(page: Page, routePattern: string, status: number, action: () => Promise<void>) {
  let release!: () => void, committed!: () => void, failed!: (reason: unknown) => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const serverDone = new Promise<void>((resolve, reject) => { committed = resolve; failed = reject; });
  await page.route(routePattern, async (route) => {
    try {
      expect((await route.fetch({ maxRetries: 0, maxRedirects: 0 })).status()).toBe(status);
      committed(); await gate; await route.abort('failed');
    } catch (e) { failed(e); await route.abort('failed'); }
  });
  try {
    await action(); await serverDone;
    await page.locator('form').evaluate((form) => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  } finally { release(); }
  await expect(page.getByRole('alert')).toContainText('Chưa nhận được kết quả');
  await page.waitForLoadState('networkidle');
  await page.unroute(routePattern);
}

test('registration response loss, duplicate retry and generic resend create one identity/challenge/outbox, then verify and login', async ({ page }) => {
  test.setTimeout(120_000);
  const pool = await poolFor(page), watch = monitor(page);
  const username = `netreg_${randomUUID().replaceAll('-', '').slice(0, 12)}`, email = `${username}@example.test`, password = 'Network!12345';
  try {
    let requests = 0;
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/auth/register')) requests++; });
    await page.goto('/register');
    await page.getByLabel('Họ và tên').fill('Network registration customer');
    await page.getByLabel('Tên đăng nhập').fill(username);
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByLabel('Xác nhận mật khẩu', { exact: true }).fill(password);
    await watch.step('abort', 'POST', /\/api\/auth\/register$/, async () => {
      await loseCommittedResponse(page, '**/api/auth/register', 201, () => page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click());
    });
    expect(requests).toBe(1);
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue(email);
    await expect(page.getByLabel('Mật khẩu', { exact: true })).toHaveValue(password);
    const id = String((await pool.query('SELECT id FROM users WHERE username=$1', [username])).rows[0].id);
    const counts = async () => (await pool.query(`SELECT
      (SELECT count(*)::int FROM users WHERE username=$1) AS users,
      (SELECT count(*)::int FROM customers WHERE user_id=$2) AS customers,
      (SELECT count(*)::int FROM password_resets WHERE user_id=$2 AND purpose='VERIFY_ACCOUNT') AS challenges,
      (SELECT count(*)::int FROM notifications WHERE user_id=$2 AND event_key LIKE 'account-verification:%') AS outbox`, [username, id])).rows[0];
    expect(await counts()).toEqual({ users: 1, customers: 1, challenges: 1, outbox: 1 });
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await auditAccessibility(page, width);
      await page.screenshot({ path: `../test-results/account-network-register-${width}.png`, fullPage: true });
    }
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
    await expect(page).toHaveURL(/\/verify-account$/); expect(requests).toBe(2);
    await page.getByRole('button', { name: 'Gửi lại mã' }).click();
    await expect(page.getByRole('status')).toContainText('Nếu tài khoản');
    expect(await counts()).toEqual({ users: 1, customers: 1, challenges: 1, outbox: 1 });
    const code = await codeFor(pool, id, 'account-verification:%');
    const wrong = `${code[0] === '0' ? '1' : '0'}${code.slice(1)}`;
    await watch.step(400, 'POST', /\/api\/auth\/verify$/, async () => {
      await page.getByLabel('Mã xác minh').fill(wrong);
      await page.getByRole('button', { name: 'Xác minh', exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await page.waitForLoadState('networkidle');
    });
    expect((await pool.query('SELECT status FROM users WHERE id=$1', [id])).rows[0].status).toBe('PENDING_VERIFICATION');
    await watch.step(401, 'GET', /\/api\/auth\/me$/, async () => {
      await page.getByLabel('Mã xác minh').fill(code);
      // Route URL changes before the lazy login page/session probe settles.
      // Wait for the actual probe, rather than ending the expected-error scope
      // during the brief network-idle gap before that request starts.
      await Promise.all([
        page.waitForResponse((r) => r.request().method() === 'GET' && r.url().endsWith('/api/auth/me') && r.status() === 401),
        page.getByRole('button', { name: 'Xác minh', exact: true }).click(),
      ]);
      await expect(page).toHaveURL(/\/login$/); await page.waitForLoadState('networkidle');
    });
    expect((await pool.query('SELECT status FROM users WHERE id=$1', [id])).rows[0].status).toBe('ACTIVE');
    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/account$/); await page.waitForLoadState('networkidle');
    expect(await counts()).toEqual({ users: 1, customers: 1, challenges: 1, outbox: 1 });
    expect(watch.errors).toEqual([]);
  } finally { await pool.end(); }
});

test('reset response lost after commit preserves inputs, revokes old session and lets customer login with new password', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const pool = await poolFor(page), watch = monitor(page);
  const username = `netreset_${randomUUID().replaceAll('-', '').slice(0, 12)}`, email = `${username}@example.test`, password = 'ChangedNetwork!234';
  const old = await browser.newContext({ baseURL: process.env.ECOBIKE_E2E_BASE_URL });
  try {
    const id = await seedIdentity(pool, username);
    expect((await old.request.post('/api/auth/login', { data: { identifier: username, password: 'Demo@1234' } })).ok()).toBe(true);
    await page.goto('/forgot-password');
    await page.getByLabel('Email đã xác minh').fill(email);
    await page.getByRole('button', { name: 'Gửi mã khôi phục' }).click();
    await expect(page).toHaveURL(/\/reset-password$/);
    const code = await codeFor(pool, id, 'password-reset:%');
    await page.getByLabel('Mã khôi phục').fill(code);
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill(password);
    await page.getByLabel('Xác nhận mật khẩu mới').fill(password);
    let requests = 0;
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/auth/reset-password')) requests++; });
    await watch.step('abort', 'POST', /\/api\/auth\/reset-password$/, async () => {
      await loseCommittedResponse(page, '**/api/auth/reset-password', 200, () => page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click());
    });
    expect(requests).toBe(1);
    await expect(page.getByLabel('Mật khẩu mới', { exact: true })).toHaveValue(password);
    await expect(page.getByRole('alert')).toContainText('thử đăng nhập bằng mật khẩu mới');
    expect((await old.request.get('/api/auth/me')).status()).toBe(401);
    expect((await pool.query("SELECT count(*)::int AS count FROM audit_logs WHERE user_id=$1 AND action='PASSWORD_RESET'", [id])).rows[0].count).toBe(1);
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await auditAccessibility(page, width);
      await page.screenshot({ path: `../test-results/account-network-reset-${width}.png`, fullPage: true,
        mask: [page.getByLabel('Mã khôi phục')] });
    }
    await watch.step(401, 'GET', /\/api\/auth\/me$/, async () => {
      await Promise.all([
        page.waitForResponse((r) => r.request().method() === 'GET' && r.url().endsWith('/api/auth/me') && r.status() === 401),
        page.getByRole('link', { name: /Về đăng nhập/ }).click(),
      ]);
      await expect(page).toHaveURL(/\/login$/); await page.waitForLoadState('networkidle');
    });
    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/account$/); await page.waitForLoadState('networkidle'); expect(requests).toBe(1);
    expect(watch.errors).toEqual([]);
  } finally { await old.close(); await pool.end(); }
});

test('staff list 401 after an actual logout returns to login instead of showing an empty list', async ({ page }) => {
  const pool = await poolFor(page), watch = monitor(page);
  try {
    const username = `netstaff_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    await seedIdentity(pool, username, 'demo_sales');
    expect((await page.request.post('/api/auth/login', { data: { identifier: username, password: 'Demo@1234' } })).ok()).toBe(true);
    await page.goto('/management/orders', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Đơn hàng trực tuyến' })).toBeVisible();
    const me = await (await page.request.get('/api/auth/me')).json();
    expect((await page.request.post('/api/auth/logout', { headers: { 'X-CSRF-Token': me.csrfToken } })).ok()).toBe(true);
    await watch.step(401, 'GET', /\/api\/staff\/orders\?page=1&status=PLACED$/, async () => {
      await page.getByLabel('Trạng thái').selectOption('PLACED');
      await expect(page).toHaveURL(/\/login\?redirect=/); await page.waitForLoadState('networkidle');
    });
    await expect(page.getByRole('heading', { name: 'Đơn hàng trực tuyến' })).toHaveCount(0);
    expect(watch.errors).toEqual([]);
  } finally { await pool.end(); }
});
