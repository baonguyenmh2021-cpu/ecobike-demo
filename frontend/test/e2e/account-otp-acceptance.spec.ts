import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { codeFor, monitor, poolFor } from './helpers/account-acceptance';
import { auditAccessibility } from './helpers/accessibility';

const password = 'Acceptance!12345';

async function pendingIdentity(page: Page, pool: Pool) {
  const username = `otpui_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const email = `${username}@example.test`;
  expect((await page.request.post('/api/auth/register', { data: {
    username, email, fullName: 'OTP acceptance customer', password, confirmPassword: password,
  } })).status()).toBe(201);
  const row = (await pool.query(`SELECT u.id,p.id AS challenge FROM users u JOIN password_resets p ON p.user_id=u.id
    WHERE u.username=$1 AND p.purpose='VERIFY_ACCOUNT' ORDER BY p.id DESC LIMIT 1`, [username])).rows[0];
  expect(Boolean(row?.id && row.challenge)).toBe(true);
  return { username, email, id: String(row.id), challenge: String(row.challenge) };
}

// Only mutate this test's disposable challenge; never change shared OTP settings.
async function prepareChallenge(pool: Pool, challenge: string, mode: 'expired' | 'resend', seconds = 0) {
  const client = await pool.connect();
  try {
    expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);
    await client.query('BEGIN');
    const changed = mode === 'expired'
      ? await client.query(`UPDATE password_resets SET created_at=now()-interval '1 day',expires_at=now()-interval '1 second'
          WHERE id=$1 AND purpose='VERIFY_ACCOUNT' AND used_at IS NULL`, [challenge])
      : await client.query(`UPDATE password_resets SET last_sent_at=now()-($2::int*interval '1 second')
          WHERE id=$1 AND purpose='VERIFY_ACCOUNT' AND used_at IS NULL`, [challenge, seconds]);
    expect(changed.rowCount).toBe(1);
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

async function setting(pool: Pool, key: string) {
  const value = Number((await pool.query('SELECT setting_value FROM system_settings WHERE setting_key=$1', [key])).rows[0]?.setting_value);
  expect(Number.isSafeInteger(value) && value > 0).toBe(true);
  return value;
}

async function fillVerification(page: Page, email: string, code: string) {
  await page.getByLabel('Email đăng ký').fill(email);
  await page.getByLabel('Mã xác minh').fill(code);
}

async function expectInvalidCode(page: Page, watch: ReturnType<typeof monitor>, code: string) {
  await watch.step(400, 'POST', /\/api\/auth\/verify$/, async () => {
    await page.getByLabel('Mã xác minh').fill(code);
    await page.getByRole('button', { name: 'Xác minh', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('Không thể xác minh. Kiểm tra email và mã; mã có thể sai, hết hạn hoặc đã sử dụng. Bạn có thể yêu cầu gửi lại mã.');
    await page.waitForLoadState('networkidle');
  });
  // Boolean assertion avoids putting a test OTP in failure output.
  expect(await page.getByLabel('Mã xác minh').inputValue() === code).toBe(true);
  await expect(page.getByRole('button', { name: 'Xác minh', exact: true })).toBeEnabled();
  await expect(page).toHaveURL(/\/verify-account$/);
}

test('separate username-only and email-only registration collisions stay generic and create no additional identity or challenge', async ({ page }) => {
  const pool = await poolFor(page), watch = monitor(page);
  try {
    const user = await pendingIdentity(page, pool);
    const before = (await pool.query(`SELECT u.username,u.email,u.status,
      (SELECT count(*)::int FROM customers WHERE user_id=u.id) AS customers,
      (SELECT count(*)::int FROM password_resets WHERE user_id=u.id) AS challenges,
      (SELECT count(*)::int FROM notifications WHERE user_id=u.id) AS outbox
      FROM users u WHERE u.id=$1`, [user.id])).rows[0];
    const other = `other_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    for (const input of [{ username: user.username, email: `${other}@example.test` }, { username: other, email: user.email }]) {
      await page.goto('/register');
      await page.getByLabel('Họ và tên').fill('Duplicate test customer');
      await page.getByLabel('Tên đăng nhập').fill(input.username);
      await page.getByLabel('Email', { exact: true }).fill(input.email);
      await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
      await page.getByLabel('Xác nhận mật khẩu', { exact: true }).fill(password);
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/auth/register')),
        page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click(),
      ]);
      expect(response.status()).toBe(201);
      expect(await response.json()).toEqual({ status: 'VERIFICATION_REQUIRED' });
      await expect(page).toHaveURL(/\/verify-account$/);
      await expect(page.getByLabel('Email đăng ký')).toHaveValue(input.email);
    }
    expect((await pool.query(`SELECT count(*)::int AS count FROM users WHERE username=$1 OR email=$2`, [other, `${other}@example.test`])).rows[0].count).toBe(0);
    const after = (await pool.query(`SELECT u.username,u.email,u.status,
      (SELECT count(*)::int FROM customers WHERE user_id=u.id) AS customers,
      (SELECT count(*)::int FROM password_resets WHERE user_id=u.id) AS challenges,
      (SELECT count(*)::int FROM notifications WHERE user_id=u.id) AS outbox
      FROM users u WHERE u.id=$1`, [user.id])).rows[0];
    expect(after).toEqual(before);
    expect(watch.errors).toEqual([]);
  } finally { await pool.end(); }
});

test('pending customer login refuses a full session and leaves verification available', async ({ page }) => {
  const pool = await poolFor(page), watch = monitor(page);
  try {
    const user = await pendingIdentity(page, pool);
    await watch.step(401, 'GET', /\/api\/auth\/me$/, async () => {
      await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/auth/me') && r.status() === 401),
        page.goto('/login'),
      ]);
      await expect(page.getByLabel('Tên tài khoản hoặc email')).toBeVisible();
      await page.waitForLoadState('networkidle');
    });
    await page.getByLabel('Tên tài khoản hoặc email').fill(user.username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await watch.step(401, 'POST', /\/api\/auth\/login$/, async () => {
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await page.waitForLoadState('networkidle');
    });
    await expect(page).toHaveURL(/\/login$/);
    expect((await pool.query('SELECT count(*)::int AS count FROM auth_sessions WHERE user_id=$1', [user.id])).rows[0].count).toBe(0);
    expect((await pool.query('SELECT status FROM users WHERE id=$1', [user.id])).rows[0].status).toBe('PENDING_VERIFICATION');
    await page.getByRole('link', { name: 'Xác minh email', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Kích hoạt tài khoản' })).toBeVisible();
    expect(watch.errors).toEqual([]);
  } finally { await pool.end(); }
});

for (const mode of ['expired', 'exhausted'] as const) test(`${mode} verification challenge refuses activation and retains form input`, async ({ page }) => {
  test.setTimeout(90_000);
  const pool = await poolFor(page), watch = monitor(page);
  try {
    const user = await pendingIdentity(page, pool);
    const code = await codeFor(pool, user.id, 'account-verification:%');
    if (mode === 'expired') await prepareChallenge(pool, user.challenge, 'expired');
    await page.goto('/verify-account');
    await fillVerification(page, user.email, code);
    if (mode === 'exhausted') {
      const limit = await setting(pool, 'OTP_MAX_ATTEMPTS');
      expect(limit).toBeLessThanOrEqual(20);
      const wrong = `${code[0] === '0' ? '1' : '0'}${code.slice(1)}`;
      for (let attempt = 0; attempt < limit; attempt++) await expectInvalidCode(page, watch, wrong);
      expect((await pool.query('SELECT attempts FROM password_resets WHERE id=$1', [user.challenge])).rows[0].attempts).toBe(limit);
    }
    await expectInvalidCode(page, watch, code);
    await expect(page.getByLabel('Email đăng ký')).toHaveValue(user.email);
    if (mode === 'expired') {
      for (const width of [390, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await auditAccessibility(page, width);
        await page.screenshot({ path: `../test-results/account-otp-error-${width}.png`, fullPage: true,
          mask: [page.getByLabel('Mã xác minh')] });
      }
      await page.getByLabel('Email đăng ký').focus();
      await page.keyboard.press('Tab'); await expect(page.getByLabel('Mã xác minh')).toBeFocused();
      await page.keyboard.press('Tab'); await expect(page.getByRole('button', { name: 'Xác minh', exact: true })).toBeFocused();
      await page.keyboard.press('Tab'); await expect(page.getByRole('button', { name: 'Gửi lại mã', exact: true })).toBeFocused();
    }
    expect((await pool.query('SELECT status FROM users WHERE id=$1', [user.id])).rows[0].status).toBe('PENDING_VERIFICATION');
    expect((await pool.query('SELECT used_at FROM password_resets WHERE id=$1', [user.challenge])).rows[0].used_at).toBeNull();
    expect((await pool.query("SELECT count(*)::int AS count FROM audit_logs WHERE user_id=$1 AND action='ACCOUNT_VERIFIED'", [user.id])).rows[0].count).toBe(0);
    expect(watch.errors).toEqual([]);
  } finally { await pool.end(); }
});

test('eligible resend rotates the challenge, rejects the old code and rejects a consumed code after successful verification', async ({ page }) => {
  const pool = await poolFor(page), watch = monitor(page);
  try {
    const user = await pendingIdentity(page, pool);
    const old = await codeFor(pool, user.id, 'account-verification:%');
    expect(await setting(pool, 'OTP_MAX_SENDS')).toBeGreaterThan(1);
    await prepareChallenge(pool, user.challenge, 'resend', (await setting(pool, 'OTP_RESEND_SECONDS')) + 1);
    await page.goto('/verify-account'); await fillVerification(page, user.email, old);
    await page.getByRole('button', { name: 'Gửi lại mã', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Nếu tài khoản');
    expect((await pool.query('SELECT send_count FROM password_resets WHERE id=$1', [user.challenge])).rows[0].send_count).toBe(2);
    expect((await pool.query(`SELECT status FROM notifications WHERE user_id=$1 AND event_key LIKE 'account-verification:%' ORDER BY id`, [user.id])).rows.map((r) => r.status)).toEqual(['CANCELLED', 'PENDING']);
    const code = await codeFor(pool, user.id, 'account-verification:%');
    expect(code !== old).toBe(true);
    await expectInvalidCode(page, watch, old);
    await watch.step(401, 'GET', /\/api\/auth\/me$/, async () => {
      await page.getByLabel('Mã xác minh').fill(code);
      await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/auth/me') && r.status() === 401),
        page.getByRole('button', { name: 'Xác minh', exact: true }).click(),
      ]);
      await expect(page).toHaveURL(/\/login$/); await page.waitForLoadState('networkidle');
    });
    const used = (await pool.query('SELECT used_at,verified_at FROM password_resets WHERE id=$1', [user.challenge])).rows[0];
    expect(Boolean(used.used_at && used.verified_at)).toBe(true);
    await page.goto('/verify-account'); await fillVerification(page, user.email, code);
    await expectInvalidCode(page, watch, code);
    expect((await pool.query('SELECT used_at,verified_at FROM password_resets WHERE id=$1', [user.challenge])).rows[0]).toEqual(used);
    expect((await pool.query('SELECT status FROM users WHERE id=$1', [user.id])).rows[0].status).toBe('ACTIVE');
    expect((await pool.query("SELECT count(*)::int AS count FROM audit_logs WHERE user_id=$1 AND action='ACCOUNT_VERIFIED'", [user.id])).rows[0].count).toBe(1);
    expect(watch.errors).toEqual([]);
  } finally { await pool.end(); }
});
