import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { auditAccessibility } from './helpers/accessibility';

test('UC39 accountant reconciles a real payment without changing it', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_(hang|nguyen)_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('UC39 browser test requires isolated local DB');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('requestfailed', (req) => errors.push(req.url()));
  try {
    const period = (await pool.query<{ value: string }>(`SELECT (now() AT TIME ZONE
      'Asia/Bangkok')::date::text AS value`)).rows[0].value;
    const order = await pool.query<{ id: string }>(`INSERT INTO orders(code,channel,
      status,payment_status,receiver_name,receiver_phone,subtotal,total_amount,
      placed_at,fulfillment_method) VALUES ($1,'ONLINE','COMPLETED','PAID',
      'Browser Reconciliation Buyer','0900000001',450000,450000,now(),'PICKUP') RETURNING id`,
    [`ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`]);
    const reference = `BANK${randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const payment = await pool.query<{ id: string }>(`INSERT INTO payments(order_id,
      method,amount,status,gateway_txn_id,idempotency_key,paid_at)
      VALUES ($1,'BANK_TRANSFER',450000,'SUCCESS',$2,$3,now()) RETURNING id`,
    [order.rows[0].id, reference, `browser:${randomUUID()}`]);
    const login = await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_accountant', password: 'Demo@1234' },
    });
    expect(login.ok()).toBeTruthy();
    await page.goto('/management/reconciliations');
    await expect(page.getByRole('heading', { name: 'Đối soát giao dịch' })).toBeVisible();
    await page.getByLabel('ID chứng từ nguồn').fill(payment.rows[0].id);
    await page.getByLabel('Kỳ sao kê').fill(period);
    await page.getByLabel('Mã trên sao kê').fill(reference);
    await page.getByLabel('Số tiền trên sao kê (VND)').fill('450000');
    await page.getByRole('button', { name: 'Ghi nhận kết quả' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Giao dịch khớp sao kê' }))
      .toBeVisible();
    await expect(page.getByText(`Thu #${payment.rows[0].id}`)).toBeVisible();
    await expect(page.getByRole('cell', { name: period }).first()).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width);
      await auditAccessibility(page, width);
      await page.screenshot({ path: `test-results/reconciliation-${width}.png`,
        fullPage: true });
    }
    const result = await pool.query<{ source_amount: string; status: string;
      expected_amount: string; gateway_amount: string }>(`SELECT p.amount AS source_amount,
      r.status,r.expected_amount,r.gateway_amount FROM payments p
      JOIN payment_reconciliations r ON r.payment_id=p.id WHERE p.id=$1`,
    [payment.rows[0].id]);
    expect(result.rows[0]).toEqual({ source_amount: '450000.00', status: 'MATCHED',
      expected_amount: '450000.00', gateway_amount: '450000.00' });
    expect(errors).toEqual([]);
  } finally { await pool.end(); }
});
