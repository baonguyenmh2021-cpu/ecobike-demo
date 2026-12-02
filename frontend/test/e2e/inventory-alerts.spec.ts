import { expect, test } from '@playwright/test';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';

test('UC29 warehouse reviews real stock thresholds, filters, empty and retry states', async ({ page, request }) => {
  const name = process.env.DB_NAME ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(name) || !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '')) throw Error('Isolated DB required');
  expect((await (await request.get('/api/health/database')).json()).database.database).toBe(name);
  const db = new Pool({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 5432), database: name, user: process.env.DB_USER, password: process.env.DB_PASSWORD });
  const prefix = `UC29-${randomUUID()}`, ids: string[] = [], errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
    const category = (await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
    for (let n = 0; n < 2; n++) {
      const id = (await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,$2,'ACCESSORY',$3,100,'ACTIVE') RETURNING id", [`${prefix}-${n}`, `Phụ tùng kiểm thử tồn ${n}`, category])).rows[0].id; ids.push(id);
      if (n === 0) await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,10,4,3,5)', [id]);
    }
    expect((await page.request.post('/api/auth/login', { data: { identifier: 'demo_warehouse', password: 'Demo@1234' } })).ok()).toBeTruthy();
    await page.goto('/management/inventory/alerts');
    await page.getByLabel('SKU hoặc tên sản phẩm', { exact: true }).fill(prefix);
    await page.getByRole('button', { name: 'Tìm tồn kho', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Kết quả · 2 SKU', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Tồn thấp · thiếu 2 so với ngưỡng', exact: true })).toBeVisible();
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) await page.screenshot({ path: `test-results/inventory-alerts-${width}.png`, fullPage: true });
    }
    await page.getByLabel('Loại cảnh báo', { exact: true }).selectOption('INCONSISTENT');
    await expect(page.getByRole('heading', { name: 'Kết quả · 1 SKU', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Cần đối soát dữ liệu', exact: true })).toBeVisible();
    await page.getByLabel('SKU hoặc tên sản phẩm', { exact: true }).fill(`${prefix}-absent`);
    await page.getByRole('button', { name: 'Tìm tồn kho', exact: true }).click();
    await expect(page.getByText('Không có cảnh báo phù hợp.', { exact: true })).toBeVisible();
    // Failure/recovery handling only; the stock assertions above use the actual API and PostgreSQL.
    await page.route('**/api/inventory/alerts?**', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Tạm thời không thể kiểm tra kho.' }) }));
    await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Tạm thời không thể kiểm tra kho.');
    await page.unroute('**/api/inventory/alerts?**');
    await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
    await expect(page.getByText('Không có cảnh báo phù hợp.', { exact: true })).toBeVisible();
    await page.getByLabel('Loại cảnh báo', { exact: true }).focus(); await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Tải lại', exact: true })).toBeFocused();
    expect(errors).toEqual([]);
  } finally {
    if ((await db.query('SELECT current_database() name')).rows[0].name === name) {
      await db.query('DELETE FROM inventories WHERE product_id=ANY($1::bigint[])', [ids]);
      await db.query('DELETE FROM products WHERE id=ANY($1::bigint[])', [ids]);
    }
    await db.end();
  }
});
