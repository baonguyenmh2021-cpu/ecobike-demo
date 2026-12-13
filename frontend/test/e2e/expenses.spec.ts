import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { auditAccessibility } from './helpers/accessibility';

const { revenueFixture } = createRequire(import.meta.url)(
  '../../../backend/test/helpers/revenue-fixture.cjs',
);

async function guard(page: Page) {
  const name = process.env.DB_NAME ?? '';
  expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['127.0.0.1', 'localhost']).toContain(process.env.DB_HOST);
  for (const key of [
    'INVENTORY_ALERT_WORKER_ENABLED',
    'PRICING_WORKER_ENABLED',
    'HOLD_SWEEP_ENABLED',
    'NOTIFICATION_WORKER_ENABLED',
  ]) {
    expect(process.env[key]).not.toBe('true');
  }
  const health = await (await page.request.get('/api/health/database')).json();
  expect(health.database.database).toBe(name);
  return name;
}

async function login(page: Page, actor = 'accountant') {
  await guard(page);
  const res = await page.request.post('/api/auth/login', {
    data: { identifier: `demo_${actor}`, password: 'Demo@1234' },
  });
  expect(res.status()).toBe(200);
}

test('UC41 ExpensesPage workflow, monthly closure, OPEN-month adjustment, UC44/UC59 closed profit & 5-width Axe', async ({
  page,
}) => {
  test.setTimeout(180000);
  const name = await guard(page);
  const db = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    database: name,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });

  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('requestfailed', (req) => errors.push(req.url()));
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
  });

  try {
    await login(page, 'accountant');
    const me = await (await page.request.get('/api/auth/me')).json();
    const f = await revenueFixture(db, me.user.id, { returnCost: '61.50' });
    const m1 = f.from.slice(0, 7);
    const m2 = f.to.slice(0, 7);

    await page.goto(`/management/expenses?from=${f.from}&to=${f.to}&channel=ALL`);
    await expect(
      page.getByRole('heading', { name: 'Chi phí vận hành & chốt kỳ', exact: true }),
    ).toBeVisible();

    // Confirm accrual voucher in m1 (no cash outflow!) -> 90 ONLINE / 190 POS.
    await page.getByLabel('Số hiệu chứng từ').fill(`HD-THUE-${m1}`);
    await page.getByLabel('Tổng tiền chứng từ (VND)').fill('280.00');
    await page.getByLabel('Diễn giải chi phí').fill('Thuê mặt bằng tháng kiểm thử E2E');
    await page.getByLabel('Ngày dịch vụ (#1)').fill(`${m1}-10`);
    await page.getByLabel('Số tiền kỳ (VND)').fill('280.00');
    await page.getByRole('button', { name: 'Xác nhận chứng từ' }).click();

    await expect(page.getByText(/Đã xác nhận chứng từ chi phí EXP-/)).toBeVisible();
    const kpiRegion = page.getByRole('region', { name: 'Tổng hợp chi phí kỳ' });
    await expect(kpiRegion.getByText('280.00 VND', { exact: true })).toBeVisible();
    await expect(kpiRegion.getByText('90.00 VND', { exact: true })).toBeVisible();
    await expect(kpiRegion.getByText('190.00 VND', { exact: true })).toBeVisible();

    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBe(true);
      await auditAccessibility(page, width);
      await page.screenshot({
        path: `test-results/uc41-expenses-${width}.png`,
        fullPage: true,
      });
    }

    // Close month m1 -> freezes allocations.
    await page.getByRole('button', { name: `Chốt kỳ ${m1}` }).click();
    await expect(page.getByText(new RegExp(`Đã chốt kỳ chi phí ${m1}`))).toBeVisible();

    // Post adjustment into OPEN month m2 referencing original voucher.
    await page.getByRole('button', { name: 'Xem / Điều chỉnh' }).first().click();
    await expect(
      page.getByRole('heading', { name: /Chi tiết chứng từ EXP-/ }),
    ).toBeVisible();
    await page.getByLabel('Phạm vi kênh điều chỉnh').selectOption('POS');
    await page.getByLabel('Số hiệu chứng từ điều chỉnh').fill(`DC-${m2}`);
    await page.getByLabel(/Số tiền điều chỉnh \(có thể âm\)/).fill('-20.00');
    await page.getByLabel('Lý do điều chỉnh').fill('Điều chỉnh giảm kỳ sau khi kỳ trước đã chốt');
    await page.getByLabel('Ngày dịch vụ điều chỉnh').fill(`${m2}-05`);
    await page.getByLabel('Số tiền điều chỉnh kỳ').fill('-20.00');
    await page.getByRole('button', { name: 'Ghi bút toán điều chỉnh' }).click();
    await expect(page.getByText(/Đã lập bút toán điều chỉnh EXPA-/)).toBeVisible();
    await expect(page.getByText('Chứng từ chi phí đã xác nhận (1)')).toBeVisible();
    await expect(page.locator('ul li', { hasText: 'EXPA-' })).toBeVisible();

    // Verify closed m1 inside Accountant UC44 FinanceReportPage
    await page.goto(`/management/finance-report?from=${f.from}&to=${f.to}&channel=ALL`);
    await expect(
      page.getByText(/Chi phí vận hành: 280.00 VND \(COMPLETE\)/),
    ).toBeVisible();
    await expect(
      page.getByText(/Lợi nhuận hoạt động: -204.50 VND \(COMPLETE\)/),
    ).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await auditAccessibility(page, 1440);
    await page.screenshot({
      path: 'test-results/uc44-finance-closed-1440.png',
      fullPage: true,
    });

    // Verify Owner UC59 sees closed operating expenses & profit + read-only /management/expenses
    await login(page, 'owner');
    await page.goto(`/management/reports/profit?from=${f.from}&to=${f.to}&channel=ALL`);
    const profitMetrics = page.getByRole('region', { name: 'Chỉ số lợi nhuận tổng hợp' });
    await expect(profitMetrics.getByText('280.00 VND', { exact: true })).toBeVisible();
    await expect(profitMetrics.getByText('-204.50 VND', { exact: true })).toBeVisible();
    await expect(profitMetrics.getByText('-78.65%', { exact: true })).toBeVisible();

    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await auditAccessibility(page, width);
      await page.screenshot({
        path: `test-results/uc59-profit-closed-${width}.png`,
        fullPage: true,
      });
    }

    await page.goto(`/management/expenses?from=${f.from}&to=${f.to}&channel=ALL`);
    await expect(page.getByRole('region', { name: 'Tổng hợp chi phí kỳ' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xác nhận chứng từ' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ghi bút toán điều chỉnh' })).toHaveCount(0);

    expect(errors).toEqual([]);

    // Manager denied cleanly
    page.removeAllListeners('response');
    page.removeAllListeners('console');
    await login(page, 'manager');
    await page.goto(`/management/expenses?from=${f.from}&to=${f.to}&channel=ALL`);
    await expect(page.getByRole('alert')).toBeVisible();
  } finally {
    await db.end();
  }
});

test('Storefront loads explicit local WebP catalogue fixtures with zero 404 or console errors across desktop & mobile', async ({
  page,
}) => {
  const database = await guard(page);
  const db = new Pool({ host: process.env.DB_HOST, port: Number(process.env.DB_PORT ?? 5432), database,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD });
  try {
  const client = await db.connect();
  try {
    expect((await client.query('SELECT current_database() AS name')).rows[0].name).toBe(database);
    await client.query('BEGIN');
    // Retained business fixtures need not have photos. Publish two test-only
    // rows using actual existing assets; preserve every other image/history row.
    for (const [name, image] of [['QA Mountain bicycle', 'mountain-bike.webp'], ['QA Kids bicycle', 'kids-bike.webp']]) {
      const sku = `QA_MEDIA_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const product = (await client.query(`INSERT INTO products(sku,name,product_kind,category_id,vehicle_type_id,list_price,status)
        SELECT $1,$2,'VEHICLE',p.category_id,p.vehicle_type_id,1000,'ACTIVE'
        FROM products p WHERE p.product_kind='VEHICLE' AND p.status='ACTIVE' ORDER BY p.id LIMIT 1
        RETURNING id`, [sku, name])).rows[0]?.id;
      expect(Boolean(product)).toBe(true);
      await client.query(`INSERT INTO product_images(product_id,image_url,storage_key,alt_text,is_primary)
        VALUES($1,$2,$3,$4,true)`, [product, `/assets/images/${image}`, `qa-media:${randomUUID()}`, name]);
    }
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('requestfailed', (req) => errors.push(req.url()));
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
  });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Chuyển động theo cách của bạn/ })).toBeVisible();
  await expect(page.locator('.home-product img').first()).toBeVisible();
  const homeImgsLoaded = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('.home-product img')) as HTMLImageElement[];
    return imgs.length > 0 && imgs.every((img) => img.complete && img.naturalWidth > 0);
  });
  expect(homeImgsLoaded).toBe(true);
  await auditAccessibility(page, 1440);
  await page.screenshot({ path: 'test-results/storefront-home-1440.png', fullPage: true });

  await page.goto('/products?limit=12');
  await expect(page.locator('.product-card img').first()).toBeVisible();
  const catalogImgStats = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('.product-card img')) as HTMLImageElement[];
    const srcs = new Set(imgs.map((img) => new URL(img.src).pathname));
    return {
      count: imgs.length,
      allLoaded: imgs.every((img) => img.complete && img.naturalWidth > 0),
      uniqueAssets: srcs.size,
    };
  });
  expect(catalogImgStats.count).toBeGreaterThan(0);
  expect(catalogImgStats.allLoaded).toBe(true);
  expect(catalogImgStats.uniqueAssets).toBeGreaterThan(1);
  await auditAccessibility(page, 1440);
  await page.screenshot({ path: 'test-results/storefront-products-1440.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
    true,
  );
  await auditAccessibility(page, 390);
  await page.screenshot({ path: 'test-results/storefront-products-390.png', fullPage: true });

  expect(errors).toEqual([]);
  } finally { await db.end(); }
});
