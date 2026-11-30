import { expect, test } from '@playwright/test';
import { createDecipheriv, createHash, randomUUID } from 'node:crypto';
import { Pool } from 'pg';

function openNotice(body: string, secret: string) {
  expect(body.startsWith('enc:v1:')).toBe(true);
  const packed = Buffer.from(body.slice(7), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm',
    createHash('sha256').update(secret).digest(), packed.subarray(0, 12));
  decipher.setAuthTag(packed.subarray(12, 28));
  return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString('utf8');
}

test('UC13 guest verifies email before viewing only its order', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  const secret = process.env.OTP_SECRET ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD ||
    secret.length < 32) throw new Error('Order tracking browser test requires isolated DB and test OTP secret');
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const email = `track_${randomUUID().slice(0, 8)}@example.test`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const order = await pool.query<{ id: string }>(`INSERT INTO orders(code,channel,
      status,payment_status,receiver_name,receiver_phone,receiver_email,subtotal,
      total_amount,placed_at,fulfillment_method)
      VALUES ($1,'ONLINE','PLACED','UNPAID','Browser Tracking','0900000001',$2,
      750000,750000,now(),'PICKUP') RETURNING id`, [code, email]);
    const product = await pool.query<{ id: string }>(
      "SELECT id FROM products WHERE sku='XD001'");
    await pool.query(`INSERT INTO order_items(order_id,product_id,quantity,unit_price,
      discount_amount,tax_amount,sku_snapshot,name_snapshot)
      VALUES ($1,$2,1,750000,0,0,'XD001','Xe đạp địa hình mẫu')`,
    [order.rows[0].id, product.rows[0].id]);
    await page.goto(`/track-order?code=${code}`);
    await page.getByLabel('Email gắn với đơn (khách mua nhanh)').fill(email);
    await page.getByRole('button', { name: 'Tra cứu' }).click();
    await expect(page.getByRole('status')).toContainText('mã xác minh đã được gửi');
    const notice = await pool.query<{ body: string }>(`SELECT body FROM notifications
      WHERE recipient=$1 AND event_key LIKE 'order-tracking:%' ORDER BY id DESC LIMIT 1`, [email]);
    expect(notice.rowCount).toBe(1);
    const otp = openNotice(notice.rows[0].body, secret).match(/: (\d{6})\./)?.[1];
    expect(otp).toMatch(/^\d{6}$/);
    await page.getByLabel('Mã xác minh 6 chữ số').fill(otp!);
    await page.getByRole('button', { name: 'Xác minh và xem đơn' }).click();
    await expect(page.getByRole('heading', { name: 'Thông tin đơn hàng' })).toBeVisible();
    await expect(page.getByText(code, { exact: true })).toBeVisible();
    await expect(page.getByText('Xe đạp địa hình mẫu')).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/order-tracking-${width}.png`, fullPage: true });
      }
    }
    await page.getByLabel('Lý do hủy').fill('Thay đổi nhu cầu mua hàng');
    await page.getByRole('button', { name: 'Xác nhận yêu cầu hủy' }).click();
    await expect(page.getByRole('status')).toContainText('Đơn đã hủy');
    await expect(page.getByText('Đã hủy', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Gửi phản hồi về đơn này' }).click();
    await expect(page.getByRole('heading', { name: 'Gửi phản hồi' })).toBeVisible();
    await page.getByLabel('Loại phản hồi').selectOption('COMPLAINT');
    await page.getByLabel('Nội dung').fill('Tôi cần hỗ trợ về đơn hàng đã hủy.');
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/feedback-${width}.png`, fullPage: true });
      }
    }
    await page.getByRole('button', { name: 'Gửi phản hồi' }).click();
    await expect(page.getByRole('status')).toContainText('Đã tiếp nhận phản hồi FB');
    await page.getByRole('link', { name: 'Xem lịch sử xử lý' }).click();
    await expect(page.getByRole('heading', { name: /FB\d+/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Lịch sử trao đổi' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await pool.end(); }
});
