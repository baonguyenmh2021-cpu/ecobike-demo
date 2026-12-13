import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

test('UC24 staff table, guest creation and audited edit use live PostgreSQL', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Staff customer browser test requires isolated local DB');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const username = `browser_staff_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const guestName = `Guest ${randomUUID().replaceAll('-', '').slice(0, 8)}`;
  let staffId: string | undefined;
  const errors: string[] = [];
  let expectingLoginProbe = false;
  let loginProbeCount = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (expectingLoginProbe && message.location().url.endsWith('/api/auth/me') &&
      message.text().includes('status of 401')) return;
    errors.push(message.text());
  });
  page.on('requestfailed', (r) => errors.push(r.url()));
  page.on('response', (r) => {
    if (expectingLoginProbe && r.status() === 401 && r.request().method() === 'GET' &&
      r.url().endsWith('/api/auth/me')) { loginProbeCount++; return; }
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });
  try {
    expect((await pool.query('SELECT current_database() AS name')).rows[0].name).toBe(dbName);
    const staff = await pool.query<{ id: string }>(`INSERT INTO users(username,email,role_id,status,
      password_hash,verified_at,email_verified_at)
      SELECT $1,$2,r.id,'ACTIVE',u.password_hash,now(),now()
      FROM users u CROSS JOIN roles r WHERE u.username='demo_user'
      AND r.code='SALES_STAFF' RETURNING id`, [username, `${username}@example.test`]);
    expect(staff.rowCount).toBe(1); staffId = staff.rows[0].id;
    expectingLoginProbe = true;
    try { await page.goto('/login', { waitUntil: 'networkidle' }); }
    finally { expectingLoginProbe = false; }
    expect(loginProbeCount).toBe(1);
    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Demo@1234');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/management$/);
    await page.getByRole('link', { name: 'Khách hàng', exact: true }).click();
    await expect(page).toHaveURL(/\/management\/customers$/);
    await expect(page.getByRole('heading', { name: 'Danh sách khách hàng' })).toBeVisible();
    await expect(page.locator('.management-table tbody tr').first()).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/management-customers-${width}.png`, fullPage: true });
      }
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await page.getByLabel('Họ và tên').fill(guestName);
    await page.getByLabel('Điện thoại').fill('0900000001');
    await page.getByLabel('Căn cứ tạo hồ sơ').fill('Customer confirmed details at the counter.');
    await page.getByRole('button', { name: 'Tạo hồ sơ' }).click();
    await expect(page.getByRole('status')).toContainText('Đã tạo hồ sơ');
    const row = page.getByRole('row', { name: new RegExp(guestName) });
    await expect(row).toBeVisible();
    await row.getByRole('link', { name: 'Xem hồ sơ' }).click();
    await expect(page).toHaveURL(/\/management\/customers\/\d+$/);
    const customerId = page.url().split('/').at(-1)!;
    await page.getByLabel('Họ và tên').fill(`${guestName} Edited`);
    await page.getByLabel('Căn cứ cập nhật').fill('Customer confirmed changes in person at the counter.');
    await page.getByRole('button', { name: 'Lưu hồ sơ' }).click();
    await expect(page.getByRole('status')).toContainText('Hồ sơ khách tại quầy đã được cập nhật');
    const saved = await pool.query<{ user_id: string | null; full_name: string; phone: string }>(
      'SELECT user_id,full_name,phone FROM customers WHERE id=$1', [customerId]);
    expect(saved.rows[0].user_id).toBe(null);
    expect(saved.rows[0].full_name).toBe(`${guestName} Edited`);
    expect(saved.rows[0].phone).toBe('0900000001');
    const audit = await pool.query<{ action: string }>(`SELECT action FROM audit_logs
      WHERE entity='customers' AND entity_id=$1 AND action='GUEST_CUSTOMER_UPDATED'`, [customerId]);
    expect(audit.rowCount).toBe(1);
    await page.goto('/management/customers/1');
    await expect(page.getByText('Địa chỉ liên hệ của tài khoản cần chủ tài khoản xác minh')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lưu hồ sơ' })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    if (staffId) await pool.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [staffId]);
    await pool.end();
  }
});
