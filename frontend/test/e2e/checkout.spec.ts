import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

test('UC11 guest confirms a quote and creates one held unpaid order', async ({ page, request }) => {
  test.setTimeout(60_000);
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Checkout browser test requires isolated local DB');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const sku = `BROWSER_CHECKOUT_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const product = await pool.query<{ id: string }>(`INSERT INTO products(sku,name,
      product_kind,category_id,brand_id,vehicle_type_id,list_price,cost_price_reference,
      warranty_months,battery_warranty_months,warranty_policy_version,status,description,color)
      SELECT $1,'Browser checkout fixture',product_kind,category_id,brand_id,
      vehicle_type_id,750000,cost_price_reference,warranty_months,battery_warranty_months,
      warranty_policy_version,'ACTIVE',description,color
      FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1 RETURNING id`, [sku]);
    expect(product.rowCount).toBe(1);
    await pool.query(`INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,
      quarantine_quantity,min_quantity) VALUES ($1,2,0,0,2)`, [product.rows[0].id]);
    await page.goto(`/products/${sku}`);
    await page.getByRole('button', { name: 'Thêm vào giỏ' }).click();
    await expect(page.getByRole('status')).toContainText('Đã thêm vào giỏ');
    await page.getByRole('link', { name: 'Xem giỏ hàng' }).click();
    await page.getByRole('link', { name: 'Tiếp tục đặt hàng' }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByText('750.000 ₫').first()).toBeVisible();
    await page.getByRole('radio', { name: /Giao hàng/ }).check();
    await expect(page.getByLabel('Địa chỉ giao hàng')).toBeVisible();
    await page.getByRole('radio', { name: /Nhận tại cửa hàng/ }).check();
    await expect(page.getByLabel('Địa chỉ giao hàng')).toHaveCount(0);
    await expect(page.getByText('750.000 ₫').first()).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/checkout-${width}.png`, fullPage: true });
      }
    }
    await page.getByLabel('Tên người nhận').fill('Browser Buyer');
    await page.getByLabel('Số điện thoại').fill('0900000001');
    await page.getByLabel('Email nhận mã xác minh đơn hàng')
      .fill(`checkout_${randomUUID().slice(0, 8)}@example.test`);
    await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click();
    await expect(page.getByRole('heading', { name: /Đã đặt đơn ORD/ })).toBeVisible();
    await expect(page.getByText('Trạng thái: đã đặt, chưa thanh toán.', { exact: false })).toBeVisible();
    const order = await pool.query<{ status: string; payment_status: string;
      receiver_email: string;
      reserved_quantity: number; hold_status: string }>(`SELECT o.status,o.payment_status,
      o.receiver_email,i.reserved_quantity,r.status AS hold_status FROM orders o
      JOIN order_items oi ON oi.order_id=o.id JOIN inventory_reservations r
      ON r.order_item_id=oi.id JOIN inventories i ON i.product_id=oi.product_id
      WHERE oi.product_id=$1 ORDER BY o.id DESC LIMIT 1`, [product.rows[0].id]);
    expect(order.rows[0]).toMatchObject({ status: 'PLACED', payment_status: 'UNPAID',
      reserved_quantity: 1, hold_status: 'HELD' });
    expect(order.rows[0].receiver_email).toMatch(/@example\.test$/);
    const notifications = await pool.query("SELECT status,body FROM notifications WHERE channel='INVENTORY' AND recipient=$1", [product.rows[0].id]);
    expect(notifications.rows).toHaveLength(1);
    expect(notifications.rows[0].status).toBe('OPEN');
    expect(JSON.parse(notifications.rows[0].body).available).toBe('1');
    expect((await page.request.post('/api/auth/login', {data: {identifier: 'demo_warehouse', password: 'Demo@1234'}})).ok()).toBeTruthy();
    await page.goto('/management/inventory/alerts');
    await page.getByRole('link', {name: 'Lịch sử cảnh báo tồn thấp', exact: true}).click();
    await page.getByLabel('Trạng thái cảnh báo', {exact: true}).selectOption('OPEN');
    const notice = page.getByRole('row').filter({hasText: sku});
    await expect(notice).toHaveCount(1);
    await expect(notice.getByRole('cell', {name: 'Đang cảnh báo', exact: true})).toBeVisible();
    for (const width of [390,768,1024,1440,1920]) {
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width===390 || width===1440) await page.screenshot({path:`test-results/stock-notifications-${width}.png`,fullPage:true});
    }
    expect(errors).toEqual([]);
  } finally { await pool.end(); }
});
