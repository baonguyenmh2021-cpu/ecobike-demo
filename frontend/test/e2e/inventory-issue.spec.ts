import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

test('UC28 warehouse staff issues held accessory through live UI', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Inventory browser test requires isolated local DB');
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
    const stock = (await pool.query<{ product_id: string }>(`SELECT i.product_id FROM
      inventories i JOIN products p ON p.id=i.product_id
      WHERE p.product_kind='ACCESSORY' AND i.average_unit_cost IS NOT NULL
      AND i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity>=1
      ORDER BY i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity DESC LIMIT 1`)).rows[0];
    expect(stock).toBeTruthy();
    const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const order = await pool.query<{ id: string }>(`INSERT INTO orders(code,channel,status,
      payment_status,receiver_name,receiver_phone,shipping_address,subtotal,total_amount,
      placed_at,fulfillment_method,hold_expires_at)
      VALUES ($1,'ONLINE','CONFIRMED','UNPAID','Browser Buyer','0900000001','Test address',
      100,100,now(),'DELIVERY',now()+interval '30 minutes') RETURNING id`, [code]);
    const item = await pool.query<{ id: string }>(`INSERT INTO order_items(order_id,product_id,
      quantity,unit_price,sku_snapshot,name_snapshot)
      VALUES ($1,$2,1,100,'TEST','Browser accessory') RETURNING id`,
    [order.rows[0].id, stock.product_id]);
    const hold = await pool.query<{ id: string }>(`INSERT INTO inventory_reservations
      (order_item_id,quantity,status,expires_at,operation_key)
      VALUES ($1,1,'HELD',now()+interval '30 minutes',$2) RETURNING id`,
    [item.rows[0].id, `hold:${code}`]);
    const increased = await pool.query(`UPDATE inventories SET reserved_quantity=
      reserved_quantity+1 WHERE product_id=$1 AND quantity_on_hand-reserved_quantity-
      quarantine_quantity>=1`, [stock.product_id]);
    expect(increased.rowCount).toBe(1);
    const login = await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_warehouse', password: 'Demo@1234' },
    });
    expect(login.ok()).toBe(true);
    await page.goto('/management/inventory/reservations');
    await expect(page.getByRole('heading', { name: 'Xuất hàng đã giữ' })).toBeVisible();
    await expect(page.getByText(code, { exact: true })).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/inventory-list-${width}.png`, fullPage: true });
      }
    }
    await page.getByRole('row', { name: new RegExp(code) })
      .getByRole('link', { name: 'Xuất hàng' }).click();
    await expect(page.getByRole('heading', { name: code })).toBeVisible();
    await page.getByRole('button', { name: 'Xác nhận xuất kho' }).click();
    await expect(page.getByRole('status')).toContainText('Đã ghi nhận xuất kho');
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/inventory-detail-${width}.png`, fullPage: true });
    }
    const result = (await pool.query<{ status: string }>(`SELECT status FROM orders WHERE id=$1`,
      [order.rows[0].id])).rows[0];
    expect(result.status).toBe('PICKED');
    expect(errors).toEqual([]);
    expect(hold.rows[0].id).toBeTruthy();
  } finally { await pool.end(); }
});

test('UC28 warehouse staff assigns a vehicle frame and sees it after issue', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Inventory browser test requires isolated local DB');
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
    const candidate = (await pool.query<{ product_id: string; vehicle_id: string;
      frame_number: string }>(`SELECT i.product_id,v.id AS vehicle_id,v.frame_number
      FROM inventories i JOIN products p ON p.id=i.product_id
      JOIN vehicle_units v ON v.product_id=p.id
      WHERE p.product_kind='VEHICLE' AND v.status='AVAILABLE'
      AND v.actual_cost IS NOT NULL AND i.quantity_on_hand-i.reserved_quantity-
      i.quarantine_quantity>=1 AND NOT EXISTS
      (SELECT 1 FROM order_items oi WHERE oi.vehicle_unit_id=v.id)
      ORDER BY i.quantity_on_hand DESC LIMIT 1`)).rows[0];
    expect(candidate).toBeTruthy();
    const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const order = await pool.query<{ id: string }>(`INSERT INTO orders(code,channel,status,
      payment_status,receiver_name,receiver_phone,shipping_address,subtotal,total_amount,
      placed_at,fulfillment_method,hold_expires_at)
      VALUES ($1,'ONLINE','CONFIRMED','UNPAID','Browser Buyer','0900000001','Test address',
      100,100,now(),'DELIVERY',now()+interval '30 minutes') RETURNING id`, [code]);
    const item = await pool.query<{ id: string }>(`INSERT INTO order_items(order_id,product_id,
      quantity,unit_price,sku_snapshot,name_snapshot)
      VALUES ($1,$2,1,100,'TEST','Browser vehicle') RETURNING id`,
    [order.rows[0].id, candidate.product_id]);
    const hold = await pool.query<{ id: string }>(`INSERT INTO inventory_reservations
      (order_item_id,quantity,status,expires_at,operation_key)
      VALUES ($1,1,'HELD',now()+interval '30 minutes',$2) RETURNING id`,
    [item.rows[0].id, `hold:${code}`]);
    expect((await pool.query(`UPDATE inventories SET reserved_quantity=reserved_quantity+1
      WHERE product_id=$1 AND quantity_on_hand-reserved_quantity-quarantine_quantity>=1`,
    [candidate.product_id])).rowCount).toBe(1);
    const login = await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_warehouse', password: 'Demo@1234' },
    });
    expect(login.ok()).toBe(true);
    await page.goto(`/management/inventory/reservations/${hold.rows[0].id}`);
    await expect(page.getByRole('heading', { name: code })).toBeVisible();
    await page.getByLabel('Số khung xe').selectOption(candidate.vehicle_id);
    await page.getByRole('button', { name: 'Xác nhận xuất kho' }).click();
    await expect(page.getByRole('status')).toContainText('Đã ghi nhận xuất kho');
    await expect(page.getByText(`Đã xuất kho · Số khung ${candidate.frame_number}.`)).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/inventory-vehicle-${width}.png`, fullPage: true });
      }
    }
    const unit = (await pool.query<{ status: string; reserved_order_id: string }>(`
      SELECT status,reserved_order_id FROM vehicle_units WHERE id=$1`,
    [candidate.vehicle_id])).rows[0];
    expect(unit.status).toBe('ALLOCATED');
    expect(unit.reserved_order_id).toBe(order.rows[0].id);
    expect(errors).toEqual([]);
  } finally { await pool.end(); }
});
