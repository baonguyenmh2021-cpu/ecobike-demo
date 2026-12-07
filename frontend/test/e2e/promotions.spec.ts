import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { auditAccessibility } from './helpers/accessibility';

const widths = [390, 768, 1024, 1440, 1920];

async function guard(page: Page) {
  expect(process.env.DB_NAME ?? '').toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['localhost', '127.0.0.1']).toContain(process.env.DB_HOST);
  expect((await (await page.request.get('/api/health/database')).json()).database.database).toBe(process.env.DB_NAME);
}

async function login(page: Page, actor = 'manager') {
  await guard(page);
  expect(
    (await page.request.post('/api/auth/login', { data: { identifier: `demo_${actor}`, password: 'Demo@1234' } })).status(),
  ).toBe(200);
}

async function captureWidths(page: Page, name: string) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await auditAccessibility(page, width);
    await page.screenshot({ path: `../test-results/uc48-${name}-${width}.png`, fullPage: true });
  }
}

test('UC48 manager creates, activates, verifies preview, disables promotion across 5 widths and keyboard', async ({ page }) => {
  test.setTimeout(180000);
  await login(page, 'manager');

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('requestfailed', (r) => errors.push(r.url()));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });

  const code = `E2E48_${randomUUID().slice(0, 6).toUpperCase()}`;
  await page.goto('/management/promotions');
  await expect(page.getByRole('heading', { name: 'Chính sách khuyến mãi', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Khuyến mãi', exact: true }).click();
  await page.getByRole('button', { name: 'Tạo chương trình mới', exact: true }).click();

  await page.getByLabel('Mã khuyến mãi').fill(code);
  await page.getByLabel('Mức giảm (%)').fill('12');
  await page.getByLabel('Mức giảm tối đa (đ, tùy chọn)').fill('800000');
  await page.getByLabel('Đơn tối thiểu (đ, tùy chọn)').fill('2000000');
  await page.getByLabel('Số lượt tối đa (tùy chọn)').fill('20');
  await page.getByLabel('Phạm vi sản phẩm').selectOption('SKU');
  await expect(page.getByLabel(/Chọn sản phẩm áp dụng/)).toBeVisible();
  const firstSku = page.locator('.promotions-sku-item input[type="checkbox"]').first();
  await expect(firstSku).toBeVisible();
  await firstSku.check();

  await captureWidths(page, 'create');
  await page.getByRole('button', { name: 'Lưu chương trình nháp', exact: true }).click();

  await expect(page.getByRole('heading', { name: `Khuyến mãi · ${code}` })).toBeVisible();

  // Keyboard flow to activate
  const reasonBox = page.getByLabel('Lý do kích hoạt');
  await reasonBox.focus();
  await expect(reasonBox).toBeFocused();
  await page.keyboard.type('Manager activates verified promotion policy');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel(/Tôi xác nhận các điều kiện khuyến mãi/)).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Kích hoạt chương trình', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByText(/Đã kích hoạt chương trình khuyến mãi/)).toBeVisible();
  await captureWidths(page, 'active');

  // Disable promotion
  await page.getByLabel('Lý do ngừng áp dụng').fill('End test campaign cleanly');
  await page.getByLabel(/Tôi xác nhận ngừng áp dụng/).check();
  await page.getByRole('button', { name: 'Ngừng áp dụng', exact: true }).click();
  await expect(page.getByText(/Đã ngừng áp dụng chương trình khuyến mãi/)).toBeVisible();

  // Filter list for created promotion
  await page.getByRole('link', { name: 'Danh sách khuyến mãi', exact: true }).click();
  await page.getByLabel('Tìm theo mã').fill(code);
  await page.getByRole('button', { name: 'Lọc khuyến mãi', exact: true }).click();
  await expect(page.getByRole('link', { name: `Xem ${code}` })).toBeVisible();
  expect(errors).toEqual([]);
});

test('UC48 rejects non-manager access cleanly', async ({ page }) => {
  await login(page, 'warehouse');
  expect((await page.request.get('/api/promotions')).status()).toBe(403);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/management/promotions');
  await expect(page.getByRole('alert')).toContainText('không có quyền');
  await expect(page.getByRole('link', { name: 'Khuyến mãi', exact: true })).toHaveCount(0);
  await auditAccessibility(page, 1280);
});
