import { expect, test } from '@playwright/test';
import { createDecipheriv, createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';

function openNotice(body: string, secret: string): string {
  expect(body.startsWith('enc:v1:')).toBe(true);
  const packed = Buffer.from(body.slice(7), 'base64url');
  const key = createHash('sha256').update(secret).digest();
  const decipher = createDecipheriv('aes-256-gcm', key, packed.subarray(0, 12));
  decipher.setAuthTag(packed.subarray(12, 28));
  return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
}

test('UC06/07 browser register, verify and sign in', async ({ page, request }) => {
  const browserErrors: string[] = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const locUrl = message.location()?.url ?? '';
    if (locUrl.endsWith('/api/auth/me') && message.text().includes('status of 401')) return;
    browserErrors.push(message.text());
  });
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  const secret = process.env.OTP_SECRET ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD ||
    secret.length < 32) {
    throw new Error('Registration browser test requires local isolated DB and test OTP secret');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const username = `browser_reg_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const email = `${username}@example.test`;
  try {
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/register');
      await expect(page.getByRole('heading', { name: 'Tạo tài khoản' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/register-${width}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await page.getByLabel('Họ và tên').fill('Browser Customer');
    await page.getByLabel('Tên đăng nhập').fill(username);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Browser@12345');
    await page.getByLabel('Xác nhận mật khẩu').fill('Browser@12345');
    await page.getByRole('button', { name: 'Tạo tài khoản' }).click();
    await expect(page).toHaveURL(/\/verify-account$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'test-results/verify-account-390.png', fullPage: true });
    const pending = await pool.query<{ status: string }>('SELECT status FROM users WHERE username=$1', [username]);
    expect(pending.rows[0].status).toBe('PENDING_VERIFICATION');
    const notice = await pool.query<{ body: string }>(`SELECT n.body FROM notifications n
      JOIN users u ON u.id=n.user_id WHERE u.username=$1 AND n.event_key LIKE 'account-verification:%'
      ORDER BY n.id DESC LIMIT 1`, [username]);
    const code = openNotice(notice.rows[0].body, secret).match(/\b\d{6}\b/)?.[0];
    expect(code).toMatch(/^\d{6}$/);
    await page.getByLabel('Mã xác minh').fill(code!);
    await page.getByRole('button', { name: 'Xác minh', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('status')).toContainText('Email đã xác minh');
    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Browser@12345');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/account$/);
    await page.screenshot({ path: 'test-results/registration-account.png', fullPage: true });
    expect(browserErrors).toEqual([]);
  } finally { await pool.end(); }
});
