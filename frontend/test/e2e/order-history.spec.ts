import { expect, test } from '@playwright/test';

test('UC16 customer sees own history and responsive empty filter', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName)) {
    throw new Error('Order history browser test requires isolated database');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const login = await page.request.post('/api/auth/login', {
    data: { identifier: 'demo_user', password: 'Demo@1234' },
  });
  expect(login.ok()).toBe(true);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/account/orders');
  await expect(page.getByRole('heading', { name: 'Lịch sử mua hàng' })).toBeVisible();
  await expect(page.getByText('ORD101', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: 'test-results/order-history-list-1440.png', fullPage: true });
  await page.getByLabel('Tháng').fill('2020-01');
  await expect(page.getByText('Chưa có đơn hàng trong bộ lọc này.')).toBeVisible();
  for (const width of [390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390 || width === 1440) {
      await page.screenshot({ path: `test-results/order-history-${width}.png`, fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});
