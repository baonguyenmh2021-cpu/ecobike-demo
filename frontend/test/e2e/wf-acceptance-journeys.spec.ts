import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { auditAccessibility } from './helpers/accessibility';

const { Pool } = createRequire(import.meta.url)('pg');
const ALL_WIDTHS = [390, 768, 1024, 1440, 1920];
const CHECK_WIDTHS = [390, 1440];

async function assertTestEnvironment(page: Page) {
  expect(process.env.DB_NAME ?? '').toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['127.0.0.1', 'localhost']).toContain(process.env.DB_HOST ?? '');
  const health = await (await page.request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(process.env.DB_NAME);
}

async function loginAs(page: Page, actor: string) {
  const meRes = await page.request.get('/api/auth/me');
  if (meRes.ok()) {
    const me = await meRes.json() as { csrfToken?: string };
    if (me?.csrfToken) {
      await page.request.post('/api/auth/logout', {
        headers: { 'x-csrf-token': me.csrfToken },
      });
    }
  }
  const res = await page.request.post('/api/auth/login', {
    data: { identifier: `demo_${actor}`, password: 'Demo@1234' },
  });
  expect(res.status()).toBe(200);
}

async function verifyRoutesAccessible(
  page: Page,
  routes: string[],
  widths: number[] = CHECK_WIDTHS,
  screenshotName?: string,
) {
  for (const route of routes) {
    await page.goto(route, { waitUntil: 'load' });
    await expect(page.locator('main')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Đang tải' })).toHaveCount(0);
    await expect(page.getByRole('heading').first()).toBeVisible();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 960 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await auditAccessibility(page, width);
      if (screenshotName && route === routes[0]) {
        await page.screenshot({
          path: `../test-results/stage6-${screenshotName}-${width}.png`,
          fullPage: true,
        });
      }
    }
  }
}

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('requestfailed', (req) => errors.push(`requestfailed: ${req.url()}`));
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('/api/auth/me')) {
      errors.push(`http ${res.status()}: ${res.url()}`);
    }
  });
  return errors;
}

test('Stage 6 Browser WF01/WF07/WF09: Storefront -> Cart -> Checkout -> Staff Online Orders & Customer Portal with Axe across 5 widths', async ({ page }) => {
  test.setTimeout(240_000);
  await assertTestEnvironment(page);
  const db = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });
  const errors = trackErrors(page);

  try {
    const sku = `WF_E2E_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
    const prod = (
      await db.query(
        `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
           list_price,cost_price_reference,warranty_months,battery_warranty_months,
           warranty_policy_version,status,description,color)
         SELECT $1,'Xe điện Stage 6 E2E','VEHICLE',category_id,brand_id,vehicle_type_id,
           9500000,cost_price_reference,warranty_months,battery_warranty_months,
           warranty_policy_version,'ACTIVE',description,color
         FROM products WHERE status='ACTIVE' AND product_kind='VEHICLE' ORDER BY id LIMIT 1
         RETURNING id`,
        [sku],
      )
    ).rows[0];
    await db.query(
      'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,2,0,0,1)',
      [prod.id],
    );
    await db.query(
      "INSERT INTO product_images(product_id,image_url,storage_key,alt_text,is_primary,sort_order) VALUES ($1,'/assets/images/electric-scooter.webp',$2,'Ảnh xe điện Stage 6 E2E',true,1)",
      [prod.id, `published-stage6:${randomUUID()}`],
    );

    // Public storefront home & product detail -> add to cart -> checkout
    await verifyRoutesAccessible(page, ['/', '/products'], CHECK_WIDTHS, 'storefront');
    await page.goto(`/products/${sku}`, { waitUntil: 'load' });
    const detailImg = page.locator('img').first();
    await expect(detailImg).toBeVisible();
    expect(await detailImg.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Thêm vào giỏ' }).click();
    await expect(page.getByRole('status')).toContainText('Đã thêm vào giỏ');

    await page.getByRole('link', { name: 'Xem giỏ hàng' }).click();
    await verifyRoutesAccessible(page, ['/cart'], CHECK_WIDTHS);
    await page.getByRole('link', { name: 'Tiếp tục đặt hàng' }).click();
    await expect(page).toHaveURL(/\/checkout$/);

    await page.getByLabel('Tên người nhận').fill('Khách Stage 6');
    await page.getByLabel('Số điện thoại').fill('0909888777');
    await page.getByLabel('Email nhận mã xác minh đơn hàng').fill(`stage6_${randomUUID().slice(0, 6)}@example.test`);
    await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click();
    const orderHeading = page.getByRole('heading', { name: /Đã đặt đơn ORD/ });
    await expect(orderHeading).toBeVisible();
    const orderCode = (await orderHeading.innerText()).match(/ORD\d+/)?.[0];
    expect(orderCode).toBeTruthy();

    // Sales staff filters PLACED online orders, confirms the new order, and passes Axe across all 5 widths
    await loginAs(page, 'sales');
    await verifyRoutesAccessible(page, ['/management/orders'], ALL_WIDTHS, 'sales-orders');
    await page.getByLabel('Trạng thái').selectOption('PLACED');
    await expect(page.getByText(orderCode!, { exact: true })).toBeVisible();
    await page.getByRole('row', { name: new RegExp(orderCode!) }).getByRole('link', { name: 'Xử lý' }).click();
    await expect(page.getByRole('heading', { name: orderCode! })).toBeVisible();
    await page.getByRole('button', { name: 'Xác nhận đơn' }).click();
    await expect(page.getByRole('status')).toContainText('Đơn đã được xác nhận');
    await auditAccessibility(page, 1440);

    // Logged-in customer visits account portal, history, warranty lookup & track-order
    await loginAs(page, 'user');
    await verifyRoutesAccessible(
      page,
      ['/account', '/account/profile', '/account/orders', '/track-order', '/warranty/lookup'],
      CHECK_WIDTHS,
    );
    expect(errors).toEqual([]);
  } finally {
    await db.end();
  }
});

test('Stage 6 Browser Multi-Role Sweep (WF02..WF16): Every staff/manager/owner/admin portal passes layout & WCAG AA Axe', async ({ page }) => {
  test.setTimeout(360_000);
  await assertTestEnvironment(page);
  const errors = trackErrors(page);

  await loginAs(page, 'sales');
  await verifyRoutesAccessible(page, ['/management/pos', '/management/customers', '/management/returns']);

  await loginAs(page, 'warehouse');
  await verifyRoutesAccessible(page, [
    '/management/products',
    '/management/purchase-orders',
    '/management/goods-receipts',
    '/management/shipments',
    '/management/inventory/reservations',
    '/management/inventory/alerts',
    '/management/stock-counts',
  ]);

  await loginAs(page, 'tech');
  await verifyRoutesAccessible(page, ['/management/warranties', '/management/repairs'], CHECK_WIDTHS, 'tech-repairs');

  await loginAs(page, 'accountant');
  await verifyRoutesAccessible(page, [
    '/management/expenses',
    '/management/finance-report',
    '/management/stock-count-costs',
    '/management/reconciliations',
    '/management/cash',
    '/management/debts',
    '/management/receipt-debts',
    '/management/accounting/invoices',
    '/management/payments',
    '/management/refunds',
  ]);

  await loginAs(page, 'manager');
  await verifyRoutesAccessible(page, [
    '/management/promotions',
    '/management/promotions/quote',
    '/management/suppliers',
    '/management/purchase-approvals',
    '/management/feedback',
    '/management/employees',
    '/management/revenue-report',
    '/management/inventory-report',
  ]);

  await loginAs(page, 'owner');
  await verifyRoutesAccessible(
    page,
    [
      '/management/dashboard',
      '/management/reports/profit',
      '/management/pricing',
      '/management/discount-exceptions',
      '/management/after-sales-exceptions',
      '/management/large-purchase-approvals',
      '/management/purchase-budgets',
      '/management/stock-count-approvals',
    ],
    ALL_WIDTHS,
    'owner-dashboard',
  );

  await loginAs(page, 'admin');
  await verifyRoutesAccessible(
    page,
    [
      '/management/users',
      '/management/staff-account-requests',
      '/management/rbac',
      '/management/rbac-changes',
      '/management/audit-logs',
    ],
    ALL_WIDTHS,
    'admin-users',
  );

  expect(errors).toEqual([]);
});
