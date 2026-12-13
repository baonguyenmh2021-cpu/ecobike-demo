import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

test('UC16 customer sees own history and responsive empty filter', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (
    !/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) ||
    !process.env.DB_PASSWORD
  ) {
    throw new Error('Order history browser test requires isolated local DB');
  }
  const health = (await (await request.get('/api/health/database')).json()) as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);

  const pool = new Pool({
    host: dbHost,
    port: Number(process.env.DB_PORT ?? 5432),
    database: dbName,
    user: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD,
  });

  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (req) => errors.push(`requestfailed: ${req.url()}`));
  page.on('response', (res) => {
    if (res.status() >= 400) {
      errors.push(`http ${res.status()}: ${res.url()}`);
    }
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });

  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const username = `hist_${suffix}`;
  const email = `${username}@example.test`;
  const orderCode = `ORDHIST${suffix.toUpperCase()}`;
  let userId: string | undefined;

  try {
    expect((await pool.query<{ name: string }>('SELECT current_database() name')).rows[0].name).toBe(
      dbName,
    );

    const insertedUser = await pool.query<{ id: string }>(
      `INSERT INTO users(username,email,role_id,status,password_hash,verified_at,email_verified_at)
       SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now()
       FROM users WHERE username='demo_user'
       RETURNING id`,
      [username, email],
    );
    expect(insertedUser.rowCount).toBe(1);
    userId = insertedUser.rows[0].id;

    const insertedCustomer = await pool.query<{ id: string }>(
      `INSERT INTO customers(user_id,full_name,email,email_verified_at)
       VALUES ($1,'History Customer',$2,now())
       RETURNING id`,
      [userId, email],
    );
    const customerId = insertedCustomer.rows[0].id;

    const product = await pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1`,
    );
    expect(product.rowCount).toBe(1);

    const insertedOrder = await pool.query<{ id: string }>(
      `INSERT INTO orders(code,channel,customer_id,status,payment_status,receiver_name,
         receiver_phone,receiver_email,subtotal,total_amount,placed_at,fulfillment_method)
       VALUES ($1,'ONLINE',$2,'PLACED','UNPAID','History Customer','0900000001',$3,
         5500000,5500000,now(),'PICKUP')
       RETURNING id`,
      [orderCode, customerId, email],
    );
    await pool.query(
      `INSERT INTO order_items(order_id,product_id,quantity,unit_price,discount_amount,
         tax_amount,sku_snapshot,name_snapshot)
       VALUES ($1,$2,1,5500000,0,0,'XD001',$3)`,
      [insertedOrder.rows[0].id, product.rows[0].id, product.rows[0].name],
    );

    const login = await page.request.post('/api/auth/login', {
      data: { identifier: username, password: 'Demo@1234' },
    });
    expect(login.ok()).toBe(true);

    await page.goto('/account/orders', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Lịch sử mua hàng' })).toBeVisible();
    await expect(page.getByText(orderCode, { exact: true })).toBeVisible();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: 'test-results/order-history-list-1440.png', fullPage: true });

    await page.getByLabel('Tháng').fill('2020-01');
    await expect(page.getByText('Chưa có đơn hàng trong bộ lọc này.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xóa bộ lọc' })).toBeVisible();

    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
      if (width === 390 || width === 1440) {
        await page.screenshot({
          path: `test-results/order-history-${width}.png`,
          fullPage: true,
        });
      }
    }

    await page.getByRole('button', { name: 'Xóa bộ lọc' }).click();
    await expect(page.getByText(orderCode, { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    if (userId) {
      await pool.query(
        'UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
        [userId],
      );
    }
    await pool.end();
  }
});
