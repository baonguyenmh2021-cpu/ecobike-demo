import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { auditAccessibility } from './helpers/accessibility';

test('expired hold explains next steps to sales and its customer without changing order or inventory', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const database = process.env.DB_NAME ?? '', host = process.env.DB_HOST ?? '';
  expect(database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['127.0.0.1', 'localhost']).toContain(host);
  for (const key of ['PRICING_WORKER_ENABLED', 'INVENTORY_ALERT_WORKER_ENABLED', 'NOTIFICATION_WORKER_ENABLED', 'HOLD_SWEEP_ENABLED']) expect(process.env[key]).toBe('false');
  expect((await (await page.request.get('/api/health/database')).json()).database.database).toBe(database);
  const pool = new Pool({ host, database, port: Number(process.env.DB_PORT ?? 5432), user: process.env.DB_USER, password: process.env.DB_PASSWORD });
  const context = await browser.newContext({ baseURL: process.env.ECOBIKE_E2E_BASE_URL });
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12), username = `hold_${suffix}`, code = `ORDHOLD${suffix}`;
  const errors: string[] = [];
  const monitor = (target: typeof page) => {
    target.on('pageerror', (e) => errors.push(e.message));
    target.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    target.on('requestfailed', (r) => errors.push(`network: ${r.url()}`));
    target.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  };
  monitor(page);
  let id = '', productId = '';
  try {
    const client = await pool.connect();
    try {
      expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(database);
      await client.query('BEGIN');
      const user = (await client.query(`INSERT INTO users(username,email,password_hash,role_id,status,verified_at,email_verified_at)
        SELECT $1,$2,password_hash,role_id,'ACTIVE',now(),now() FROM users WHERE username='demo_user' RETURNING id`, [username, `${username}@example.test`])).rows[0];
      const customer = (await client.query(`INSERT INTO customers(user_id,full_name,email,email_verified_at)
        VALUES($1,'Hold acceptance customer',$2,now()) RETURNING id`, [user.id, `${username}@example.test`])).rows[0];
      const product = (await client.query(`SELECT p.id,p.sku,p.name,p.list_price::text AS price FROM products p JOIN inventories i ON i.product_id=p.id
        WHERE p.status='ACTIVE' AND p.product_kind='ACCESSORY' AND i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity>=1
        ORDER BY p.id LIMIT 1 FOR UPDATE OF i`)).rows[0];
      expect(product).toBeTruthy(); productId = String(product.id);
      const order = (await client.query(`INSERT INTO orders(code,channel,customer_id,status,payment_status,receiver_name,receiver_phone,
        receiver_email,subtotal,total_amount,placed_at,fulfillment_method,hold_expires_at)
        VALUES($1,'ONLINE',$2,'PLACED','UNPAID','Hold acceptance customer','0900000001',$3,$4,$4,now()-interval '20 minutes','PICKUP',now()-interval '5 minutes') RETURNING id`,
      [code, customer.id, `${username}@example.test`, product.price])).rows[0]; id = String(order.id);
      const item = (await client.query(`INSERT INTO order_items(order_id,product_id,quantity,unit_price,sku_snapshot,name_snapshot)
        VALUES($1,$2,1,$3,$4,$5) RETURNING id`, [id, productId, product.price, product.sku, product.name])).rows[0];
      await client.query(`INSERT INTO inventory_reservations(order_item_id,quantity,status,created_at,expires_at,operation_key)
        VALUES($1,1,'HELD',now()-interval '20 minutes',now()-interval '5 minutes',$2)`, [item.id, `hold-acceptance:${suffix}`]);
      await client.query('UPDATE inventories SET reserved_quantity=reserved_quantity+1,version=version+1 WHERE product_id=$1', [productId]);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    const snapshot = async () => ({
      order: (await pool.query('SELECT status,payment_status,hold_expires_at FROM orders WHERE id=$1', [id])).rows,
      inventory: (await pool.query('SELECT quantity_on_hand,reserved_quantity,quarantine_quantity,version FROM inventories WHERE product_id=$1', [productId])).rows,
      reservations: (await pool.query('SELECT r.status,r.quantity,r.expires_at FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=$1 ORDER BY r.id', [id])).rows,
      audits: (await pool.query("SELECT count(*)::int AS count FROM audit_logs WHERE entity='orders' AND entity_id=$1", [id])).rows,
    });
    const before = await snapshot();
    expect((await page.request.post('/api/auth/login', { data: { identifier: 'demo_sales', password: 'Demo@1234' } })).ok()).toBe(true);
    let confirmations = 0;
    page.on('request', (r) => { if (r.method() === 'PATCH' && r.url().endsWith(`/api/staff/orders/${id}/confirm`)) confirmations++; });
    await page.goto(`/management/orders/${id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Đã hết hạn giữ hàng' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xác nhận đơn' })).toBeDisabled();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await auditAccessibility(page, width);
      await page.screenshot({ path: `../test-results/order-hold-staff-${width}.png`, fullPage: true });
    }
    await page.getByRole('button', { name: 'Tải lại thông tin đơn' }).click();
    await expect(page.getByRole('button', { name: 'Tải lại thông tin đơn' })).toBeEnabled();
    expect(confirmations).toBe(0);
    const session = await (await page.request.get('/api/auth/me')).json();
    expect((await page.request.patch(`/api/staff/orders/${id}/confirm`, { headers: { 'X-CSRF-Token': session.csrfToken } })).status()).toBe(409);
    expect(await snapshot()).toEqual(before);

    const customerPage = await context.newPage(); monitor(customerPage);
    expect((await customerPage.request.post('/api/auth/login', { data: { identifier: username, password: 'Demo@1234' } })).ok()).toBe(true);
    await customerPage.goto(`/account/orders/${code}`, { waitUntil: 'networkidle' });
    await expect(customerPage.getByRole('heading', { name: 'Đã hết hạn giữ hàng' })).toBeVisible();
    await expect(customerPage.getByText(/không có nghĩa đơn đã tự hủy hoặc đã hoàn tiền/)).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await customerPage.setViewportSize({ width, height: 900 });
      expect(await customerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await auditAccessibility(customerPage, width);
      await customerPage.screenshot({ path: `../test-results/order-hold-customer-${width}.png`, fullPage: true });
    }
    expect(await snapshot()).toEqual(before);
    expect(errors).toEqual([]);
  } finally { await context.close(); await pool.end(); }
});
