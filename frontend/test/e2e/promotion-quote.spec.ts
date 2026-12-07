import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { auditAccessibility } from './helpers/accessibility';

const { Pool } = createRequire(import.meta.url)('pg');
const widths = [390, 768, 1024, 1440, 1920];

async function guard(page: Page) {
  expect(process.env.DB_NAME ?? '').toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['localhost', '127.0.0.1']).toContain(process.env.DB_HOST);
  expect((await (await page.request.get('/api/health/database')).json()).database.database).toBe(process.env.DB_NAME);
}

async function captureWidths(page: Page, name: string) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await auditAccessibility(page, width);
    await page.screenshot({ path: `../test-results/uc23-${name}-${width}.png`, fullPage: true });
  }
}

test('UC23 buyer applies promotion at checkout and places discounted order across 5 widths', async ({ page }) => {
  test.setTimeout(180000);
  await guard(page);

  const db = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('requestfailed', (r) => errors.push(r.url()));
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().includes('/orders/quote')) errors.push(`${r.status()} ${r.url()}`);
  });

  try {
    const sku = `E2E23_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
    const prod = (
      await db.query(
        `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
           list_price,cost_price_reference,warranty_months,battery_warranty_months,
           warranty_policy_version,status,description,color)
         SELECT $1,'Xe UC23 E2E',product_kind,category_id,brand_id,vehicle_type_id,
           10000000,cost_price_reference,warranty_months,battery_warranty_months,
           warranty_policy_version,'ACTIVE',description,color
         FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1 RETURNING id::text AS id`,
        [sku],
      )
    ).rows[0];
    await db.query(
      'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,3,0,0,1)',
      [prod.id],
    );
    const promoCode = `E2E23_${randomUUID().slice(0, 6).toUpperCase()}`;
    await db.query(
      `INSERT INTO promotions(code,discount_type,discount_value,start_date,end_date,min_order,channel_scope,max_uses,stackable,status,scope_type,is_public,max_discount)
       VALUES ($1,'PERCENTAGE',10,now()-interval '1 hour',now()+interval '7 days',1000000,'ALL',5,false,'ACTIVE','ALL',true,1500000)`,
      [promoCode],
    );

    await page.goto(`/products/${sku}`);
    await page.getByRole('button', { name: 'Thêm vào giỏ' }).click();
    await expect(page.getByRole('status')).toBeVisible();

    await page.goto('/checkout');
    await expect(page.getByLabel('Mã khuyến mãi (tối đa 1 mã/đơn)')).toBeVisible();
    await page.getByLabel('Mã khuyến mãi (tối đa 1 mã/đơn)').fill(promoCode);
    await page.getByRole('button', { name: 'Áp dụng mã', exact: true }).click();
    await expect(page.getByText(new RegExp(`Đang áp dụng mã ${promoCode}`))).toBeVisible();

    await captureWidths(page, 'checkout');

    await page.getByLabel('Tên người nhận').fill('Khach hang UC23');
    await page.getByLabel('Số điện thoại').fill('0900000999');
    await page.getByLabel('Email nhận mã xác minh đơn hàng').fill('uc23@example.test');
    await page.getByRole('button', { name: 'Xác nhận đặt hàng', exact: true }).click();

    await expect(page.getByText(/Đã đặt đơn ORD/)).toBeVisible();
    await expect(page.getByText(new RegExp(`với mã ${promoCode}`))).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await db.end();
  }
});

test('UC23 sales staff previews promotion via management UI and denies unauthorized roles', async ({ page }) => {
  test.setTimeout(120000);
  await guard(page);

  expect(
    (await page.request.post('/api/auth/login', { data: { identifier: 'demo_sales', password: 'Demo@1234' } })).status(),
  ).toBe(200);

  await page.goto('/management/promotions/quote');
  await expect(page.getByRole('heading', { name: 'Kiểm tra mã khuyến mãi (UC23)', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Kiểm tra khuyến mãi', exact: true }).click();

  const codeBox = page.getByLabel('Mã khuyến mãi');
  await codeBox.focus();
  await page.keyboard.type('ECO500');
  await page.getByRole('button', { name: 'Kiểm tra mã', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Kết quả báo giá · ECO500' })).toBeVisible();
  await captureWidths(page, 'staff');

  // Warehouse without UC23 cannot access
  expect(
    (await page.request.post('/api/auth/login', { data: { identifier: 'demo_warehouse', password: 'Demo@1234' } })).status(),
  ).toBe(200);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/management/promotions/quote');
  await expect(page.getByRole('alert')).toContainText('không có quyền');
  await auditAccessibility(page, 1280);
});
