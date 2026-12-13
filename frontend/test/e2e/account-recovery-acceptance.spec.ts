import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { monitor, poolFor, codeFor, seedIdentity } from './helpers/account-acceptance';
import { auditAccessibility } from './helpers/accessibility';

const password = 'Recovery!23456';
const resetGuidance = 'Không thể đặt lại mật khẩu. Kiểm tra email, mã khôi phục và yêu cầu mật khẩu. Mã có thể hết hạn hoặc đã sử dụng; bạn có thể yêu cầu mã mới.';
async function setting(pool: Pool, key: string) {
  const value = Number((await pool.query('SELECT setting_value FROM system_settings WHERE setting_key=$1', [key])).rows[0]?.setting_value);
  expect(Number.isSafeInteger(value) && value > 0 && value <= 10000).toBe(true);
  return value;
}
async function prepareOwnChallenge(pool: Pool, id: string, mode: 'expired' | 'resend', seconds = 0) {
  const client = await pool.connect();
  try {
    expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);
    await client.query('BEGIN');
    const result = mode === 'expired'
      ? await client.query(`UPDATE password_resets SET created_at=now()-interval '1 day',expires_at=now()-interval '1 second'
          WHERE id=$1 AND used_at IS NULL`, [id])
      : await client.query(`UPDATE password_resets SET last_sent_at=now()-($2::int*interval '1 second')
          WHERE id=$1 AND used_at IS NULL`, [id, seconds]);
    expect(result.rowCount).toBe(1); await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
async function fillReset(page: Page, email: string, code: string) {
  await page.getByLabel('Email đã xác minh').fill(email);
  await page.getByLabel('Mã khôi phục').fill(code);
  await page.getByLabel('Mật khẩu mới', { exact: true }).fill(password);
  await page.getByLabel('Xác nhận mật khẩu mới').fill(password);
}
async function invalidReset(page: Page, watch: ReturnType<typeof monitor>, code: string) {
  await watch.step(400, 'POST', /\/api\/auth\/reset-password$/, async () => {
    await page.getByLabel('Mã khôi phục').fill(code);
    await page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(resetGuidance);
    await page.waitForLoadState('networkidle');
  });
  expect(await page.getByLabel('Mã khôi phục').inputValue() === code).toBe(true);
  expect(await page.getByLabel('Mật khẩu mới', { exact: true }).inputValue() === password).toBe(true);
  await expect(page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true })).toBeEnabled();
  await expect(page).toHaveURL(/\/reset-password$/);
}

for (const mode of ['expired', 'exhausted', 'consumed'] as const) test(`recovery ${mode} code cannot change credentials or replay a completed reset`, async ({ page, browser }) => {
  test.setTimeout(120_000);
  const pool = await poolFor(page), watch = monitor(page);
  const old = await browser.newContext({ baseURL: process.env.ECOBIKE_E2E_BASE_URL });
  try {
    const username = `recovery_${randomUUID().replaceAll('-', '').slice(0, 12)}`, email = `${username}@example.test`;
    const id = await seedIdentity(pool, username);
    expect((await old.request.post('/api/auth/login', { data: { identifier: username, password: 'Demo@1234' } })).status()).toBe(200);
    expect((await page.request.post('/api/auth/request-password-reset', { data: { email } })).status()).toBe(200);
    const challenge = String((await pool.query(`SELECT p.id FROM password_resets p WHERE p.user_id=$1 AND p.purpose='RESET_PASSWORD' ORDER BY p.id DESC LIMIT 1`, [id])).rows[0].id);
    const code = await codeFor(pool, id, 'password-reset:%');
    if (mode === 'expired') await prepareOwnChallenge(pool, challenge, 'expired');
    await page.goto('/reset-password'); await fillReset(page, email, code);
    let used: unknown;
    if (mode === 'exhausted') {
      const limit = await setting(pool, 'OTP_MAX_ATTEMPTS'); expect(limit).toBeLessThanOrEqual(20);
      const wrong = `${code[0] === '0' ? '1' : '0'}${code.slice(1)}`;
      for (let i = 0; i < limit; i++) await invalidReset(page, watch, wrong);
      expect((await pool.query('SELECT attempts FROM password_resets WHERE id=$1', [challenge])).rows[0].attempts).toBe(limit);
    } else if (mode === 'consumed') {
      await watch.step(401, 'GET', /\/api\/auth\/me$/, async () => {
        await Promise.all([
          page.waitForResponse((r) => r.url().endsWith('/api/auth/me') && r.status() === 401),
          page.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click(),
        ]);
        await expect(page).toHaveURL(/\/login$/); await page.waitForLoadState('networkidle');
      });
      used = (await pool.query('SELECT used_at FROM password_resets WHERE id=$1', [challenge])).rows[0].used_at;
      expect(Boolean(used)).toBe(true);
      await page.goto('/reset-password'); await fillReset(page, email, code);
    }
    await invalidReset(page, watch, code);
    expect((await pool.query("SELECT count(*)::int AS count FROM audit_logs WHERE user_id=$1 AND action='PASSWORD_RESET'", [id])).rows[0].count).toBe(mode === 'consumed' ? 1 : 0);
    expect((await old.request.get('/api/auth/me')).status()).toBe(mode === 'consumed' ? 401 : 200);
    const current = (await pool.query('SELECT used_at FROM password_resets WHERE id=$1', [challenge])).rows[0].used_at;
    if (mode === 'consumed') {
      expect(current).toEqual(used);
      expect((await page.request.post('/api/auth/login', { data: { identifier: username, password } })).status()).toBe(200);
    } else {
      expect(current).toBeNull();
      expect((await old.request.post('/api/auth/login', { data: { identifier: username, password: 'Demo@1234' } })).status()).toBe(200);
      if (mode === 'exhausted') expect((await pool.query('SELECT attempts FROM password_resets WHERE id=$1', [challenge])).rows[0].attempts).toBe(await setting(pool, 'OTP_MAX_ATTEMPTS'));
    }
    if (mode === 'expired') for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await auditAccessibility(page, width);
      await page.screenshot({ path: `../test-results/recovery-error-${width}.png`, fullPage: true, mask: [page.getByLabel('Mã khôi phục')] });
    }
    expect(watch.errors).toEqual([]);
  } finally { await old.close(); await pool.end(); }
});

test('configured login failure boundary blocks even a correct password without issuing sessions', async ({ page }) => {
  test.setTimeout(90_000);
  const pool = await poolFor(page), watch = monitor(page);
  try {
    const username = `lockout_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const id = await seedIdentity(pool, username), limit = await setting(pool, 'LOGIN_MAX_ATTEMPTS');
    expect(limit).toBeLessThanOrEqual(20);
    await watch.step(401, 'GET', /\/api\/auth\/me$/, async () => {
      await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/auth/me') && r.status() === 401), page.goto('/login')]);
      await expect(page.getByLabel('Tên tài khoản hoặc email')).toBeVisible(); await page.waitForLoadState('networkidle');
    });
    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Wrong!12345');
    for (let i = 0; i < limit; i++) await watch.step(401, 'POST', /\/api\/auth\/login$/, async () => {
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible(); await page.waitForLoadState('networkidle');
    });
    const blocked = (await pool.query('SELECT failed_login_attempts,login_blocked_until > now() AS blocked FROM users WHERE id=$1', [id])).rows[0];
    expect(blocked).toEqual({ failed_login_attempts: limit, blocked: true });
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Demo@1234');
    await watch.step(429, 'POST', /\/api\/auth\/login$/, async () => {
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('Vui lòng thử lại sau'); await page.waitForLoadState('networkidle');
    });
    expect((await pool.query('SELECT count(*)::int AS count FROM auth_sessions WHERE user_id=$1', [id])).rows[0].count).toBe(0);
    await expect(page).toHaveURL(/\/login$/); expect(watch.errors).toEqual([]);
  } finally { await pool.end(); }
});
