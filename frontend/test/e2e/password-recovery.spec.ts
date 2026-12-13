import { expect, test } from '@playwright/test';
import { createDecipheriv, createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';

function codeFromBody(body: string, secret: string): string {
  expect(body.startsWith('enc:v1:')).toBe(true);
  const packed = Buffer.from(body.slice(7), 'base64url');
  const key = createHash('sha256').update(secret).digest();
  const decipher = createDecipheriv('aes-256-gcm', key, packed.subarray(0, 12));
  decipher.setAuthTag(packed.subarray(12, 28));
  const text = Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
  const code = text.match(/\b\d{6}\b/)?.[0];
  expect(code).toMatch(/^\d{6}$/);
  return code!;
}

test('UC08 browser requests code, resets password and signs in again', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  const secret = process.env.OTP_SECRET ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD ||
    secret.length < 32) {
    throw new Error('Recovery browser test requires local isolated DB and test OTP secret');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const username = `browser_reset_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const email = `${username}@example.test`;
  let userId: string | undefined;
  const browserErrors: string[] = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const locUrl = message.location()?.url ?? '';
    if (locUrl.endsWith('/api/auth/me') && message.text().includes('status of 401')) return;
    browserErrors.push(message.text());
  });
  try {
    const inserted = await pool.query<{ id: string }>(`INSERT INTO users(username,email,role_id,status,
      password_hash,verified_at,email_verified_at)
      SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now() FROM users
      WHERE username='demo_user' RETURNING id`, [username, email]);
    expect(inserted.rowCount).toBe(1); userId = inserted.rows[0].id;
    await pool.query(`INSERT INTO customers(user_id,full_name,email,email_verified_at)
      VALUES ($1,'Reset Browser User',$2,now())`, [userId, email]);
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/forgot-password');
      await expect(page.getByRole('heading', { name: 'Quên mật khẩu' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await page.screenshot({ path: 'test-results/forgot-password-390.png', fullPage: true });
    await page.getByLabel('Email đã xác minh').fill(email);
    await page.getByRole('button', { name: 'Gửi mã khôi phục' }).click();
    await expect(page).toHaveURL(/\/reset-password$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'test-results/reset-password-390.png', fullPage: true });
    const notice = await pool.query<{ body: string }>(`SELECT body FROM notifications
      WHERE user_id=$1 AND event_key LIKE 'password-reset:%' ORDER BY id DESC LIMIT 1`, [userId]);
    const code = codeFromBody(notice.rows[0].body, secret);
    await page.getByLabel('Mã khôi phục').fill(code);
    await page.getByLabel('Mật khẩu mới', { exact: true }).fill('ResetBrowser@123');
    await page.getByLabel('Xác nhận mật khẩu mới').fill('ResetBrowser@123');
    await page.getByRole('button', { name: 'Đặt lại mật khẩu' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('status')).toContainText('Mật khẩu đã đặt lại');
    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('ResetBrowser@123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/account$/);
    expect(browserErrors).toEqual([]);
  } finally {
    if (userId) await pool.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [userId]);
    await pool.end();
  }
});
