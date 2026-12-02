import { expect, test } from '@playwright/test';

test.beforeEach(async ({ request }) => {
  const response = await request.get('/api/health/database');
  expect(response.ok()).toBeTruthy();
  const health = await response.json() as { database: { database: string } };
  expect(health.database.database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
});

test('catalog filtering and product detail use live PostgreSQL', async ({ page }) => {
  await page.goto('/products');
  await expect(page.getByRole('heading', { name: 'Sản phẩm', exact: true })).toBeVisible();
  await expect(page.locator('.product-card')).toHaveCount(12);
  const sku = await page.locator('.product-card .sku').first().textContent();
  await page.getByLabel('Tên hoặc mã SKU').fill(sku!);
  await page.getByRole('button', { name: 'Áp dụng bộ lọc' }).click();
  await expect(page.locator('.product-card')).toHaveCount(1);
  await page.locator('.product-card a').click();
  await expect(page).toHaveURL(/\/products\//);
  await expect(page.getByText(`Mã sản phẩm: ${sku}`)).toBeVisible();
  await page.getByRole('link', { name: 'Tất cả sản phẩm' }).click();
  await page.getByLabel('Giá từ').fill('200');
  await page.getByLabel('Giá đến').fill('100');
  await page.getByRole('button', { name: 'Áp dụng bộ lọc' }).click();
  await expect(page.getByRole('alert')).toContainText('Giá từ');
});

test('catalog and detail fit required viewports', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/products');
  await expect(page.locator('.product-card').first()).toBeVisible();
  const sku = await page.locator('.product-card .sku').first().textContent();
  for (const width of [390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/products', `/products/${sku}`]) {
      await page.goto(route);
      await expect(page.locator('.store-main h1')).toBeVisible();
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/catalog-${route === '/products' ? 'list' : 'detail'}-${width}.png`, fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});

test('eligible public promotion is presented as a conditional preview', async ({ page }) => {
  await page.goto('/products/XD001');
  await expect(page.getByRole('heading', { name: 'Ưu đãi tham khảo' })).toBeVisible();
  await expect(page.getByText('ECO10')).toBeVisible();
  await expect(page.getByText('EXPIRED10')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/catalog-promotion-preview.png', fullPage: true });
});
