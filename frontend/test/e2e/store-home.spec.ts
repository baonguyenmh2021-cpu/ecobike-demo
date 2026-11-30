import { expect, test } from '@playwright/test';

test.beforeEach(async ({ request }) => {
  const response = await request.get('/api/health/database');
  expect(response.ok()).toBeTruthy();
  const health = await response.json() as { database: { database: string } };
  expect(health.database.database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
});

test('storefront home uses live categories and products with working navigation', async ({ page, request }) => {
  const categoriesResponse = await request.get('/api/categories');
  const categories = (await categoriesResponse.json() as { data: { id: string; name: string }[] }).data;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Chuyển động theo cách của bạn.' })).toBeVisible();
  await expect(page.locator('.home-category')).toHaveCount(categories.length);
  await expect(page.locator('.home-product')).toHaveCount(4);
  await page.locator('.home-category').first().click();
  await expect(page).toHaveURL(/\/products\?categoryId=/);
  expect(new URL(page.url()).searchParams.get('categoryId')).toBe(categories[0].id);
  await page.goto('/');
  await page.locator('.home-product').first().click();
  await expect(page).toHaveURL(/\/products\/[^/]+$/);
  await page.goto('/system-check');
  await expect(page.getByRole('heading', { name: 'System Connection Test' })).toBeVisible();
});

test('storefront home has no overflow or browser errors at five viewport widths', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  for (const width of [390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.locator('.home-product').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tài khoản' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `test-results/store-home-${width}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});
