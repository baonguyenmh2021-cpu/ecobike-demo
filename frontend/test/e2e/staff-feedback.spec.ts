import { expect, test } from '@playwright/test';
import { Pool } from 'pg';

test('UC49 manager handles feedback through assignment, reply and resolution', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Feedback browser test requires isolated local DB');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const created = await pool.query<{ id: string }>(`INSERT INTO feedbacks(customer_id,
      order_id,feedback_type,status,due_at,content,priority)
      SELECT o.customer_id,o.id,'COMPLAINT','OPEN',now()+interval '48 hours',
      'Browser feedback requires assistance','NORMAL'
      FROM orders o WHERE o.code='ORD101' RETURNING id`);
    const id = created.rows[0].id;
    await pool.query(`INSERT INTO feedback_messages(feedback_id,message)
      VALUES ($1,'Browser feedback requires assistance')`, [id]);
    const login = await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_manager', password: 'Demo@1234' },
    });
    expect(login.ok()).toBe(true);
    await page.goto('/management/feedback');
    await expect(page.getByRole('heading', { name: 'Quản lý phản hồi' })).toBeVisible();
    await expect(page.getByText(`FB${id}`, { exact: true })).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/staff-feedback-list-${width}.png`, fullPage: true });
      }
    }
    await page.getByRole('row', { name: new RegExp(`FB${id}`) })
      .getByRole('link', { name: 'Xử lý' }).click();
    await expect(page.getByRole('heading', { name: `FB${id}` })).toBeVisible();
    await page.getByLabel('Nhân viên xử lý').selectOption('5');
    await page.getByRole('button', { name: 'Phân công' }).click();
    await expect(page.getByRole('status')).toContainText('Đã lưu thao tác');
    await page.getByLabel('Phản hồi khách').fill('Chúng tôi đã kiểm tra và sẽ hỗ trợ đơn này.');
    await page.getByRole('button', { name: 'Gửi phản hồi' }).click();
    await expect(page.getByText('Chúng tôi đã kiểm tra và sẽ hỗ trợ đơn này.')).toBeVisible();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/staff-feedback-detail-${width}.png`, fullPage: true });
    }
    await page.getByLabel('Kết quả xử lý').fill('Đã giải đáp đầy đủ và liên hệ khách hàng.');
    await page.getByRole('button', { name: 'Đóng phiếu với kết quả' }).click();
    await expect(page.getByText(/ORD101 · RESOLVED/)).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await pool.end(); }
});
