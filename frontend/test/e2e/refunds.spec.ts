import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

test('UC42 accountant creates a pending refund and verifies one outgoing bank payment', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Refund browser test requires isolated local DB');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const bankReference = `OUT${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const order = await pool.query<{ id: string }>(`INSERT INTO orders(code,channel,
      status,payment_status,receiver_name,receiver_phone,subtotal,total_amount,
      placed_at,fulfillment_method) VALUES ($1,'ONLINE','CANCEL_REQUESTED','PAID',
      'Browser Refund Buyer','0900000001',300000,300000,now(),'PICKUP') RETURNING id`, [code]);
    const payment = await pool.query<{ id: string }>(`INSERT INTO payments(order_id,
      method,amount,status,gateway_txn_id,idempotency_key,paid_at,reconciled_at)
      VALUES ($1,'BANK_TRANSFER',300000,'SUCCESS',$2,$3,now(),now()) RETURNING id`,
    [order.rows[0].id, `BANK${randomUUID().replaceAll('-', '')}`, `browser:${randomUUID()}`]);
    const login = await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_accountant', password: 'Demo@1234' },
    });
    expect(login.ok()).toBeTruthy();
    await page.goto('/management/refunds');
    await expect(page.getByRole('heading', { name: 'Khoản hoàn tiền' })).toBeVisible();
    await page.getByRole('link', { name: 'Tạo yêu cầu hoàn' }).click();
    await page.getByLabel('ID khoản đã thu').fill(payment.rows[0].id);
    await page.getByLabel('Số tiền hoàn (VND)').fill('300000');
    await page.getByLabel('Lý do và căn cứ hoàn').fill('Order canceled before handoff; full bank refund');
    await page.getByRole('button', { name: 'Tạo khoản chờ hoàn' }).click();
    await expect(page.getByRole('heading', { name: /Khoản hoàn #/ })).toBeVisible();
    await expect(page.getByText(/PENDING/)).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/refunds-${width}.png`, fullPage: true });
      }
    }
    await page.getByLabel('Mã giao dịch chi ngân hàng').fill(bankReference);
    await page.getByLabel('Căn cứ đối chiếu kết quả').fill('Matched the actual outgoing bank statement');
    await page.getByRole('button', { name: 'Ghi nhận kết quả chi' }).click();
    await expect(page.getByRole('status')).toContainText('Đã ghi nhận chi tiền');
    await expect(page.getByText(bankReference)).toBeVisible();
    const result = await pool.query<{ status: string; order_status: string;
      payment_status: string; cash_count: number }>(`SELECT r.status,
      o.status AS order_status,o.payment_status,
      (SELECT count(*)::int FROM cash_transactions c WHERE c.source_type='REFUND'
        AND c.source_id=r.id AND c.txn_type='OUT' AND c.status='POSTED') AS cash_count
      FROM refunds r JOIN orders o ON o.id=r.order_id
      WHERE r.payment_id=$1 ORDER BY r.id DESC LIMIT 1`, [payment.rows[0].id]);
    expect(result.rows[0]).toEqual({ status: 'SUCCESS', order_status: 'CANCELED',
      payment_status: 'REFUNDED', cash_count: 1 });
    expect(errors).toEqual([]);
  } finally { await pool.end(); }
});
