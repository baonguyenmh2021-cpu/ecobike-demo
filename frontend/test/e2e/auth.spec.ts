import { expect, test } from '@playwright/test';

test.beforeEach(async ({ request }) => {
  const response = await request.get('/api/health/database');
  expect(response.ok()).toBeTruthy();
  const health = await response.json() as { database: { database: string } };
  expect(health.database.database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
});

test('login layout fits required viewport widths', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url})`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  for (const width of [390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
    }));
    expect(dimensions.viewport).toBe(width);
    expect(dimensions.document).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `test-results/login-${width}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});

test('development account can sign in and revoke its session', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Tên tài khoản hoặc email').fill('demo_user');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('wrong');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Demo@1234');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText('demo_user')).toBeVisible();
  await page.screenshot({ path: 'test-results/account.png', fullPage: true });
  const cookies = await page.context().cookies();
  expect(cookies.find((cookie) => cookie.name === 'ecobike_session')?.httpOnly).toBe(true);
  await page.getByRole('button', { name: 'Đăng xuất trên tất cả thiết bị' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login$/);
});

test('temporary account reaches the change-password form', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/login');
  await page.getByLabel('Tên tài khoản hoặc email').fill('demo_temp');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('Temp@1234');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/change-password$/);
  await expect(page.getByLabel('Mật khẩu hiện tại')).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/change-password-390.png', fullPage: true });
  await page.goto('/account');
  await page.getByRole('button', { name: 'Đăng xuất trên tất cả thiết bị' }).click();
  await expect(page).toHaveURL(/\/login$/);
});
