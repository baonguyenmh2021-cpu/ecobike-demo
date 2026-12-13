import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

test('UC20 staff confirms live online order without reserving stock twice', async ({ page, request }) => {
  test.setTimeout(90_000);
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Staff order browser test requires isolated local DB');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let id: string | undefined;
  let productId: string | undefined;
  try {
    expect((await pool.query('SELECT current_database() AS name')).rows[0].name).toBe(dbName);
    const product = await pool.query<{ product_id: string }>(`SELECT product_id FROM
      inventories WHERE quantity_on_hand-reserved_quantity-quarantine_quantity>=1
      ORDER BY quantity_on_hand-reserved_quantity-quarantine_quantity DESC LIMIT 1`);
    productId = product.rows[0].product_id;
    const order = await pool.query<{ id: string }>(`INSERT INTO orders(code,channel,
      status,payment_status,receiver_name,receiver_phone,shipping_address,subtotal,
      total_amount,placed_at,fulfillment_method,hold_expires_at)
      VALUES ($1,'ONLINE','PLACED','UNPAID','Browser Buyer','0900000001',
        'Valid delivery address',100,100,now(),'DELIVERY',now()+interval '30 minutes')
      RETURNING id`, [code]);
    id = order.rows[0].id;
    const item = await pool.query<{ id: string }>(`INSERT INTO order_items(order_id,
      product_id,quantity,unit_price,sku_snapshot,name_snapshot)
      VALUES ($1,$2,1,100,'TEST','Browser product') RETURNING id`, [id, productId]);
    await pool.query(`INSERT INTO inventory_reservations(order_item_id,quantity,status,
      expires_at,operation_key) VALUES ($1,1,'HELD',now()+interval '30 minutes',$2)`,
    [item.rows[0].id, `hold:${code}`]);
    await pool.query(`UPDATE inventories SET reserved_quantity=reserved_quantity+1
      WHERE product_id=$1`, [productId]);
    await pool.query(`INSERT INTO audit_logs(action,entity,entity_id,after_json)
      VALUES ('CHECKOUT_PLACED','orders',$1,$2::json)`,
    [id, JSON.stringify({ paymentPreference: 'COD' })]);
    const before = Number((await pool.query(`SELECT reserved_quantity FROM inventories
      WHERE product_id=$1`, [productId])).rows[0].reserved_quantity);
    const login = await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_sales', password: 'Demo@1234' },
    });
    expect(login.ok()).toBe(true);
    await page.goto('/management/orders');
    await expect(page.getByRole('heading', { name: 'Đơn hàng trực tuyến' })).toBeVisible();
    // Existing report fixtures may have future dates; do not assume page 1 or erase history.
    await page.getByLabel('Trạng thái').selectOption('PLACED');
    await expect(page.getByRole('table')).toBeVisible();
    const target = page.getByText(code, { exact: true });
    const nextPage = page.getByRole('button', { name: 'Trang sau', exact: true });
    while (await target.count() === 0 && await nextPage.count() > 0 && await nextPage.isEnabled()) {
      const previousPage = await page.getByRole('navigation', { name: 'Phân trang đơn' }).innerText();
      await nextPage.click();
      await expect(page.getByRole('navigation', { name: 'Phân trang đơn' })).not.toHaveText(previousPage);
      await expect(page.getByRole('table')).toBeVisible();
    }
    await expect(page.getByText(code, { exact: true })).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/staff-orders-list-${width}.png`, fullPage: true });
      }
    }
    await page.getByRole('row', { name: new RegExp(code) })
      .getByRole('link', { name: 'Xử lý' }).click();
    await expect(page.getByRole('heading', { name: code })).toBeVisible();
    await page.getByRole('button', { name: 'Xác nhận đơn' }).click();
    await expect(page.getByRole('status')).toContainText('Đơn đã được xác nhận');
    await expect(page.getByText(/Trạng thái: Đã xác nhận/)).toBeVisible();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/staff-orders-detail-${width}.png`, fullPage: true });
    }
    const after = Number((await pool.query(`SELECT reserved_quantity FROM inventories
      WHERE product_id=$1`, [productId])).rows[0].reserved_quantity);
    expect(after).toBe(before);
    expect(errors).toEqual([]);
  } finally {
    if (id && productId) {
      const held = await pool.query<{ quantity: number }>(`SELECT COALESCE(sum(r.quantity),0)::int
        AS quantity FROM inventory_reservations r JOIN order_items oi
        ON oi.id=r.order_item_id WHERE oi.order_id=$1 AND r.status='HELD'`, [id]);
      if (held.rows[0].quantity) await pool.query(`UPDATE inventories SET
        reserved_quantity=reserved_quantity-$2 WHERE product_id=$1`,
      [productId, held.rows[0].quantity]);
      await pool.query(`DELETE FROM inventory_reservations WHERE order_item_id IN
        (SELECT id FROM order_items WHERE order_id=$1)`, [id]);
      await pool.query('DELETE FROM order_items WHERE order_id=$1', [id]);
      await pool.query('DELETE FROM orders WHERE id=$1', [id]);
    }
    await pool.end();
  }
});
