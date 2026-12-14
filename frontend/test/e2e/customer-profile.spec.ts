import { expect, test } from '@playwright/test';
import { createDecipheriv, createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';

function codeFromBody(body: string, secret: string): string {
  expect(body.startsWith('enc:v1:')).toBe(true);
  const packed = Buffer.from(body.slice(7), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm',
    createHash('sha256').update(secret).digest(), packed.subarray(0, 12));
  decipher.setAuthTag(packed.subarray(12, 28));
  const text = Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
  const code = text.match(/\b\d{6}\b/)?.[0];
  expect(code).toMatch(/^\d{6}$/);
  return code!;
}

test('UC09 browser edits owned profile and verifies a new email', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  const secret = process.env.OTP_SECRET ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD ||
    secret.length < 32) throw new Error('Profile browser test requires isolated local DB and test OTP secret');
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const username = `browser_profile_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const oldEmail = `${username}@example.test`;
  const newEmail = `${username}.new@example.test`;
  let userId: string | undefined;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const locUrl = message.location()?.url ?? '';
    if (locUrl.endsWith('/api/auth/me') && message.text().includes('status of 401')) return;
    errors.push(message.text());
  });
  try {
    const fixture = await pool.query<{ id: string }>(`INSERT INTO users(username,email,role_id,status,
      password_hash,verified_at,email_verified_at)
      SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now() FROM users
      WHERE username='demo_user' RETURNING id`, [username, oldEmail]);
    expect(fixture.rowCount).toBe(1); userId = fixture.rows[0].id;
    await pool.query(`INSERT INTO customers(user_id,full_name,email,email_verified_at)
      VALUES ($1,'Original Browser Name',$2,now())`, [userId, oldEmail]);
    await page.goto('/login');
    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Demo@1234');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/account$/);
    await page.getByRole('link', { name: 'Xem và cập nhật hồ sơ' }).click();
    await expect(page).toHaveURL(/\/account\/profile$/);
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/profile-${width}.png`, fullPage: true });
    }
    await page.getByLabel('Họ và tên').fill('Updated Browser Name');
    await page.getByLabel('Số điện thoại').fill('0901234567');
    await page.getByRole('button', { name: 'Lưu thông tin' }).click();
    await expect(page.getByRole('status')).toContainText('Thông tin cá nhân đã được cập nhật');
    await expect(page.getByText('0901234567', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Số điện thoại')).toHaveValue('0901234567');
    await page.setViewportSize({ width: 390, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'test-results/profile-phone-saved-390.png', fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: 'test-results/profile-phone-saved-1440.png', fullPage: true });
    await page.getByLabel('Email mới').fill(newEmail);
    await page.getByRole('button', { name: 'Gửi mã xác minh' }).click();
    await expect(page.getByLabel('Mã xác minh email')).toBeVisible();
    expect((await pool.query('SELECT email FROM users WHERE id=$1', [userId])).rows[0].email).toBe(oldEmail);
    const notice = await pool.query<{ body: string }>(`SELECT body FROM notifications WHERE user_id=$1
      AND event_key LIKE 'contact-verification:%' ORDER BY id DESC LIMIT 1`, [userId]);
    await page.getByLabel('Mã xác minh email').fill(codeFromBody(notice.rows[0].body, secret));
    await page.getByRole('button', { name: 'Xác nhận email mới' }).click();
    await expect(page.getByRole('status')).toContainText('Email đã xác minh');
    await expect(page.getByText(newEmail, { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Tổng quan' }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByText('0901234567')).toBeVisible();
    await expect(page.getByText('Thông tin liên hệ của bạn chưa đầy đủ')).toHaveCount(0);
    const state = await pool.query<{ email: string; full_name: string; phone: string | null; phone_verified_at: Date | null }>(`
      SELECT u.email,c.full_name,c.phone,c.phone_verified_at FROM users u JOIN customers c ON c.user_id=u.id
      WHERE u.id=$1`, [userId]);
    expect(state.rows[0].email).toBe(newEmail);
    expect(state.rows[0].full_name).toBe('Updated Browser Name');
    expect(state.rows[0].phone).toBe('0901234567');
    expect(state.rows[0].phone_verified_at).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    if (userId) await pool.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [userId]);
    await pool.end();
  }
});
