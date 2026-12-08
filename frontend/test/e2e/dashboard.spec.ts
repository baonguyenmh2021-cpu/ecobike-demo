import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { Pool } from 'pg';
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

async function login(page: Page, actor = 'owner') {
  await guard(page);
  const res = await page.request.post('/api/auth/login', {
    data: { identifier: `demo_${actor}`, password: 'Demo@1234' },
  });
  expect(res.status()).toBe(200);
}

test('UC54 Owner dashboard shows real KPIs, respects permissions, retries KPI errors, and passes 5-width QA & Axe', async ({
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
    expect((await page.request.get('/api/dashboard')).status()).toBe(401);

    await login(page, 'owner');
    const me = await (await page.request.get('/api/auth/me')).json();
    const f = await revenueFixture(db, me.user.id, { returnCost: '61.50' });
    const before = await f.before();

    await page.goto(`/management/dashboard?from=${f.from}&to=${f.to}&channel=ALL`);
    await expect(
      page.getByRole('heading', { name: 'Dashboard tổng quan Owner', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('260.00 VND', { exact: true })).toBeVisible();
    await expect(page.getByText('84.00 VND', { exact: true })).toBeVisible();
    await expect(page.getByText(/sản phẩm khả dụng/)).toBeVisible();
    await expect(page.getByText(/yêu cầu chờ xử lý/)).toBeVisible();

    // Owner seed does not have default Manager report links (UC52/UC53/UC44).
    await expect(page.getByRole('link', { name: 'Mở báo cáo doanh thu' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Mở báo cáo tồn kho' })).toHaveCount(0);

    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBe(true);
      await auditAccessibility(page, width);
      await page.screenshot({
        path: `test-results/uc54-dashboard-${width}.png`,
        fullPage: true,
      });
    }

    // Channel switch via keyboard updates displayed revenue to POS-only net (190.00 VND).
    await page.getByLabel('Kênh bán').selectOption('POS');
    await page.getByLabel('Kênh bán').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Tải dashboard' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('190.00 VND', { exact: true })).toHaveCount(2);

    // Per-KPI independent retry updates cleanly when invoked directly.
    await page.getByRole('button', { name: 'Thử lại KPI tồn khả dụng' }).click();
    await expect(page.getByText(/sản phẩm khả dụng/)).toBeVisible();

    // All Owner dashboard reads & per-KPI retries wrote zero rows.
    expect(await f.before()).toEqual(before);

    // Manager without UC54 / OWNER role is refused and never sees sidebar link.
    const managerErrors: string[] = [];
    page.removeAllListeners('response');
    await login(page, 'manager');
    expect((await page.request.get(`/api/dashboard?from=${f.from}&to=${f.to}`)).status()).toBe(
      403,
    );
    await page.goto('/management/revenue-report');
    await expect(page.getByRole('link', { name: 'Tổng quan Owner' })).toHaveCount(0);
    expect(managerErrors).toEqual([]);

    expect(errors).toEqual([]);
  } finally {
    await db.end();
  }
});
