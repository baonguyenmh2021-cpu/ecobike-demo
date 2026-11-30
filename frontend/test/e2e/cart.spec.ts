import { expect, test } from '@playwright/test';
import { Pool } from 'pg';

test('UC10 guest adds, edits and removes a live SKU without reserving stock', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Cart browser test requires isolated local DB');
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
    const result = await pool.query<{ id: string; sku: string; reserved_quantity: number }>(`
      SELECT p.id,p.sku,i.reserved_quantity FROM products p
      JOIN v_inventory v ON v.product_id=p.id
      JOIN inventories i ON i.product_id=p.id
      WHERE p.status='ACTIVE' AND v.available_quantity>=3 ORDER BY p.id LIMIT 1`);
    expect(result.rowCount).toBe(1);
    const product = result.rows[0];
    await page.goto(`/products/${encodeURIComponent(product.sku)}`);
    await page.getByRole('button', { name: 'Thêm vào giỏ' }).click();
    await expect(page.getByRole('status')).toContainText('Đã thêm vào giỏ');
    await page.getByRole('link', { name: 'Xem giỏ hàng' }).click();
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByRole('heading', { name: 'Giỏ hàng của bạn' })).toBeVisible();
    await expect(page.getByText(`Mã: ${product.sku}`)).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/cart-${width}.png`, fullPage: true });
      }
    }
    await page.getByLabel('Số lượng').fill('2');
    await page.getByRole('button', { name: 'Cập nhật' }).click();
    await expect(page.getByRole('status')).toContainText('Đã cập nhật số lượng');
    const cart = await pool.query<{ quantity: number }>(`SELECT ci.quantity FROM cart_items ci
      JOIN carts c ON c.id=ci.cart_id WHERE ci.product_id=$1 AND c.guest_token_hash IS NOT NULL
      ORDER BY ci.id DESC LIMIT 1`, [product.id]);
    expect(cart.rows[0].quantity).toBe(2);
    const stock = await pool.query<{ reserved_quantity: number }>(
      'SELECT reserved_quantity FROM inventories WHERE product_id=$1', [product.id]);
    expect(stock.rows[0].reserved_quantity).toBe(product.reserved_quantity);
    await page.getByRole('button', { name: 'Bỏ khỏi giỏ' }).click();
    await expect(page.getByRole('heading', { name: 'Giỏ hàng đang trống' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await pool.end(); }
});
