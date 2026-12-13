import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

test.beforeEach(async ({ request }) => {
  const response = await request.get('/api/health/database');
  expect(response.ok()).toBeTruthy();
  const health = await response.json() as { database: { database: string } };
  expect(health.database.database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
});

test('login layout fits required viewport widths', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const locUrl = message.location()?.url ?? '';
    if (locUrl.endsWith('/api/auth/me') && message.text().includes('status of 401')) return;
    errors.push(`${message.text()} (${locUrl})`);
  });
  page.on('response', (response) => {
    if (response.status() === 401 && response.url().endsWith('/api/auth/me')) return;
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  for (const width of [390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
    }));
    expect(dimensions.viewport).toBe(width);
    expect(dimensions.document).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `test-results/login-${width}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});

test('development account can sign in and revoke its session', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Tên tài khoản hoặc email').fill('demo_user');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('wrong');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Demo@1234');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText('demo_user').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/account.png', fullPage: true });
  const cookies = await page.context().cookies();
  expect(cookies.find((cookie) => cookie.name === 'ecobike_session')?.httpOnly).toBe(true);
  await page.getByRole('button', { name: 'Đăng xuất trên tất cả thiết bị' }).click();
  await page.getByRole('button', { name: 'Xác nhận đăng xuất toàn bộ thiết bị' }).click();
  await expect(page).toHaveURL(new URL('/',page.url()).href);
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login$/);
});

test('temporary account reaches the change-password form', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Temporary-account browser fixture requires isolated local DB');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const username = `browser_temp_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  let userId: string | undefined;
  try {
    const fixture = await pool.query<{ id: string }>(`INSERT INTO users(username,email,
      role_id,status,password_hash,verified_at,email_verified_at,must_change_password,
      temporary_password_expires_at)
      SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now(),true,
        now()+interval '1 hour' FROM users WHERE username='demo_temp' RETURNING id`,
    [username, `${username}@example.test`]);
    expect(fixture.rowCount).toBe(1);
    userId = fixture.rows[0].id;
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/login');
    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Temp@1234');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/change-password$/);
    await expect(page.getByLabel('Mật khẩu hiện tại')).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'test-results/change-password-390.png', fullPage: true });
    await page.goto('/account');
    await page.getByRole('button', { name: 'Đăng xuất trên tất cả thiết bị' }).click();
    await page.getByRole('button', { name: 'Xác nhận đăng xuất toàn bộ thiết bị' }).click();
    await expect(page).toHaveURL(/\/login$/);
  } finally {
    if (userId) await pool.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [userId]);
    await pool.end();
  }
});

test('UC03 changes password through the browser and requires a fresh login', async ({ page, request }) => {
  test.setTimeout(60_000);
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Browser password-change fixture requires local ecobike_test_codex_* DB environment');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({
    host: dbHost, port: Number(process.env.DB_PORT ?? 5432), database: dbName,
    user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD,
  });
  const username = `browser_pw_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  let userId: string | undefined;
  try {
    const fixture = await pool.query<{ id: string }>(`
      INSERT INTO users(username,email,role_id,status,password_hash,verified_at,
        email_verified_at,must_change_password,temporary_password_expires_at)
      SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now(),true,
        now()+interval '1 hour'
      FROM users WHERE username='demo_user' RETURNING id
    `, [username, `${username}@example.test`]);
    expect(fixture.rowCount).toBe(1);
    userId = fixture.rows[0].id;

    await page.goto('/login');
    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Demo@1234');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/change-password$/);
    await page.getByLabel('Mật khẩu hiện tại').fill('Demo@1234');
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill('Browser@12345');
    await page.getByLabel('Nhập lại mật khẩu mới').fill('Different@123');
    await page.getByRole('button', { name: 'Đổi mật khẩu' }).click();
    await expect(page.getByRole('alert')).toContainText('không khớp');

    await page.getByLabel('Mật khẩu hiện tại').fill('Wrong@1234');
    await page.getByLabel('Nhập lại mật khẩu mới').fill('Browser@12345');
    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/api/auth/change-password') && response.status() === 400),
      page.getByRole('button', { name: 'Đổi mật khẩu' }).click(),
    ]);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/change-password$/);

    await page.getByLabel('Mật khẩu hiện tại').fill('Demo@1234');
    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/api/auth/change-password') && response.status() === 200),
      page.getByRole('button', { name: 'Đổi mật khẩu' }).click(),
    ]);
    await expect(page).toHaveURL(/\/login\?changed=1$/);
    await expect(page.getByRole('status')).toContainText('Mật khẩu đã đổi');
    await page.screenshot({ path: 'test-results/auth-password-changed.png', fullPage: true });
    const cookies = await page.context().cookies();
    expect(cookies.some((cookie) => cookie.name === 'ecobike_session')).toBe(false);

    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Browser@12345');
    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/api/auth/login') && response.status() === 200),
      page.getByRole('button', { name: 'Đăng nhập' }).click(),
    ]);
    await expect(page).toHaveURL(/\/account$/);
    const state = await pool.query<{ must_change_password: boolean }>(
      'SELECT must_change_password FROM users WHERE id=$1', [userId]);
    expect(state.rows[0].must_change_password).toBe(false);
  } finally {
    if (userId) await pool.query(`
      UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL
    `, [userId]);
    await pool.end();
  }
});
