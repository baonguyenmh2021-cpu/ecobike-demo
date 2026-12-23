import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { auditAccessibility } from './helpers/accessibility';

test('UC12 checkout bank transfer is reconciled before staff confirms the order', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Payment browser test requires isolated local DB');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const sku = `BROWSER_PAYMENT_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const bankReference = `BANK${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    expect((await pool.query('SELECT current_database() AS name')).rows[0].name).toBe(dbName);
    const product = await pool.query<{ id: string }>(`INSERT INTO products(sku,name,
      product_kind,category_id,brand_id,vehicle_type_id,list_price,cost_price_reference,
      warranty_months,battery_warranty_months,warranty_policy_version,status,description,color)
      SELECT $1,'Browser payment fixture',product_kind,category_id,brand_id,
      vehicle_type_id,750000,cost_price_reference,warranty_months,battery_warranty_months,
      warranty_policy_version,'ACTIVE',description,color
      FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1 RETURNING id`, [sku]);
    expect(product.rowCount).toBe(1);
    await pool.query(`INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,
      quarantine_quantity) VALUES ($1,2,0,0)`, [product.rows[0].id]);
    await page.goto(`/products/${sku}`);
    await page.getByRole('button', { name: 'Thêm vào giỏ' }).click();
    await page.getByRole('link', { name: 'Xem giỏ hàng' }).click();
    await page.getByRole('link', { name: 'Tiếp tục đặt hàng' }).click();
    await page.getByRole('radio', { name: /Chuyển khoản/ }).check();
    await page.getByLabel('Tên người nhận').fill('Browser Bank Buyer');
    await page.getByLabel('Số điện thoại').fill('0900000001');
    await page.getByLabel('Email nhận mã xác minh đơn hàng')
      .fill(`payment_${randomUUID().slice(0, 8)}@example.test`);
    await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click();
    await expect(page.getByRole('heading', { name: /Đã đặt đơn ORD/ })).toBeVisible();
    await expect(page.getByText(/Đơn đang chờ đối chiếu chuyển khoản/)).toBeVisible();
    const order = await pool.query<{ id: string; total_amount: string }>(`
      SELECT o.id,o.total_amount FROM orders o JOIN order_items oi ON oi.order_id=o.id
      WHERE oi.product_id=$1 ORDER BY o.id DESC LIMIT 1`, [product.rows[0].id]);
    expect(order.rowCount).toBe(1);
    const orderId = order.rows[0].id;
    expect((await pool.query('SELECT fulfillment_method FROM orders WHERE id=$1', [orderId])).rows[0].fulfillment_method)
      .toBe('PICKUP');
    expect((await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_sales', password: 'Demo@1234' },
    })).ok()).toBeTruthy();
    await page.goto(`/management/orders/${orderId}`);
    const denied = page.waitForResponse(response => response.url().endsWith(`/staff/orders/${orderId}/confirm`)
      && response.request().method() === 'PATCH');
    await page.getByRole('button', { name: /Xác nhận đơn/ }).click();
    expect((await denied).status()).toBe(409);
    await expect(page.getByRole('alert')).toContainText('Phát sinh xung đột dữ liệu.');
    await expect(page.getByText('Đơn chọn chuyển khoản cần đối soát đủ tiền trước khi xác nhận.')).toBeVisible();
    expect((await pool.query(`SELECT o.status,o.payment_status,
      (SELECT count(*)::int FROM payments p WHERE p.order_id=o.id) AS payments,
      (SELECT count(*)::int FROM audit_logs a WHERE a.entity='orders' AND a.entity_id=o.id
        AND a.action='ORDER_CONFIRMED') AS confirmations FROM orders o WHERE o.id=$1`, [orderId])).rows[0])
      .toEqual({ status: 'PLACED', payment_status: 'UNPAID', payments: 0, confirmations: 0 });
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await auditAccessibility(page, width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/payment-bank-gate-${width}.png`, fullPage: true });
      }
    }
    const login = await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_accountant', password: 'Demo@1234' },
    });
    expect(login.ok()).toBeTruthy();
    await page.goto('/management/payments');
    const row = page.getByRole('row').filter({
      has: page.locator(`a[href="/management/payments/${orderId}"]`),
    });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Browser Bank Buyer');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: '../test-results/stage5/payment-list-1440.png', fullPage: true });
    await row.getByRole('link', { name: 'Đối chiếu' }).click();
    await expect(page).toHaveURL(new RegExp(`/management/payments/${orderId}$`));
    await expect(page.getByRole('heading', { name: 'Xác nhận chuyển khoản', exact: true })).toBeVisible();
    await page.screenshot({ path: '../test-results/stage5/payment-awaiting-1440.png', fullPage: true });
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/payments-${width}.png`, fullPage: true });
      }
    }
    await page.getByLabel('Mã giao dịch ngân hàng').fill(bankReference);
    await page.getByLabel('Căn cứ đối chiếu').fill('Matched actual bank statement and payer');
    await page.getByRole('button', { name: 'Xác nhận đã thu' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Đã ghi nhận khoản chuyển' })).toBeVisible();
    await expect(page.getByText(bankReference)).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: '../test-results/stage5/payment-recorded-1440.png', fullPage: true });
    const receipt = await pool.query<{ payment_status: string; amount: string;
      cash_status: string; cash_amount: string }>(`SELECT o.payment_status,p.amount,
      c.status AS cash_status,c.amount AS cash_amount FROM orders o
      JOIN payments p ON p.order_id=o.id JOIN cash_transactions c
        ON c.source_type='PAYMENT' AND c.source_id=p.id WHERE o.id=$1`, [orderId]);
    expect(receipt.rows).toEqual([{ payment_status: 'PAID',
      amount: order.rows[0].total_amount, cash_status: 'POSTED',
      cash_amount: order.rows[0].total_amount }]);
    const logout = await page.request.get('/api/auth/me');
    const session = await logout.json() as { csrfToken: string };
    expect((await page.request.post('/api/auth/logout', {
      headers: { 'X-CSRF-Token': session.csrfToken },
    })).ok()).toBeTruthy();
    expect((await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_sales', password: 'Demo@1234' },
    })).ok()).toBeTruthy();
    await page.goto(`/management/orders/${orderId}`);
    await page.getByRole('button', { name: /Xác nhận đơn/ }).click();
    await expect(page.getByRole('status')).toContainText('Đơn đã được xác nhận');
    expect((await pool.query(`SELECT status FROM orders WHERE id=$1`, [orderId])).rows[0].status)
      .toBe('CONFIRMED');
    expect(errors).toEqual([]);
  } finally { await pool.end(); }
});
