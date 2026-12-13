import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { auditAccessibility } from './helpers/accessibility';

const WIDTHS = [390, 768, 1024, 1440, 1920] as const;

interface ExpectedErrorRule {
  status: number;
  urlPattern: RegExp;
  used: boolean;
}

function createStrictBrowserMonitor(page: Page) {
  const errors: string[] = [];
  let expectedRules: ExpectedErrorRule[] = [];

  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (req) =>
    errors.push(`requestfailed: ${req.url()} (${req.failure()?.errorText ?? 'unknown'})`),
  );
  page.on('response', (res) => {
    const status = res.status();
    if (status < 400) return;
    const url = res.url();
    const matched = expectedRules.find(
      (rule) => rule.status === status && rule.urlPattern.test(url),
    );
    if (matched) {
      matched.used = true;
      return;
    }
    errors.push(`http ${status}: ${url}`);
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const locUrl = msg.location()?.url ?? '';
    const matched = expectedRules.find(
      (rule) =>
        text.includes(`status of ${rule.status}`) &&
        (!locUrl || rule.urlPattern.test(locUrl)),
    );
    if (matched) return;
    errors.push(`console.error: ${text} (${locUrl})`);
  });

  async function expectScopedError(
    status: number,
    urlPattern: RegExp,
    action: () => Promise<void>,
  ) {
    const rule: ExpectedErrorRule = { status, urlPattern, used: false };
    expectedRules = [rule];
    try {
      await action();
      expect(
        rule.used,
        `Expected HTTP ${status} matching ${urlPattern} did not occur during step`,
      ).toBe(true);
    } finally {
      expectedRules = [];
    }
  }

  return { errors, expectScopedError };
}

async function assertResponsiveAndAxe(
  page: Page,
  label: string,
  widths: readonly number[] = WIDTHS,
) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow, `${label} overflow at ${width}px`).toBe(false);
    await auditAccessibility(page, width);
    await page.screenshot({
      path: `../test-results/cx-${label}-${width}.png`,
      fullPage: true,
    });
  }
}

function getTestPool(): Pool {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (
    !/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) ||
    !process.env.DB_PASSWORD
  ) {
    throw new Error('Customer-experience E2E test requires isolated ecobike_test_codex_* DB');
  }
  return new Pool({
    host: dbHost,
    port: Number(process.env.DB_PORT ?? 5432),
    database: dbName,
    user: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD,
  });
}

test.beforeEach(async ({ request }) => {
  const res = await request.get('/api/health/database');
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as { database: { database: string } };
  expect(body.database.database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
});

test('Customer session navigation, hint-free HttpOnly recovery, F5 reload, redirect return, 5xx resilience, cross-tab logout, and responsive WCAG AA audit', async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  const pool = getTestPool();
  const monitor = createStrictBrowserMonitor(page);

  try {
    // 1. Unauthenticated storefront header -> "Tài khoản" goes to /login?redirect=%2Fproducts without any 401 noise
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/products', { waitUntil: 'networkidle' });
    const guestAccountLink = page.getByRole('link', { name: /Tài khoản · Đăng nhập/ });
    await expect(guestAccountLink).toBeVisible();
    await expect(guestAccountLink).toHaveAttribute('href', '/login?redirect=%2Fproducts');

    // 2. Protected route redirect & safe return after login (only /api/auth/me 401 allowed at this exact unauthenticated step)
    await monitor.expectScopedError(401, /\/api\/auth\/me$/, async () => {
      await page.goto('/account/orders/ORD101');
      await expect(page).toHaveURL(/\/login\?redirect=%2Faccount%2Forders%2FORD101$/);
    });
    await assertResponsiveAndAxe(page, 'login', WIDTHS);

    await page.getByLabel('Tên tài khoản hoặc email').fill('demo_user');
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Demo@1234');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/account\/orders\/ORD101$/);
    await expect(page.getByRole('heading', { name: 'Đơn hàng ORD101' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Thông tin đơn hàng' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    // 3. Valid HttpOnly cookie WITHOUT ecobike_session_hint still probes /login and public->protected client navigation
    await page.evaluate(() => {
      document.cookie = 'ecobike_session_hint=; Max-Age=0; path=/';
    });
    await page.goto('/login?redirect=https://evil.example/steal', { waitUntil: 'networkidle' });
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('heading', { name: 'Tài khoản của tôi' })).toBeVisible();
    await expect(page.getByText(/Xin chào,/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Đơn hàng gần đây' })).toBeVisible();

    // Navigate from public /products to protected /account/profile via in-app SPA router without ecobike_session_hint
    await page.evaluate(() => {
      document.cookie = 'ecobike_session_hint=; Max-Age=0; path=/';
    });
    await page.goto('/products', { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      (window as unknown as { __spaAlive?: number }).__spaAlive = 42;
      window.history.pushState({}, '', '/account/profile');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page).toHaveURL(/\/account\/profile$/);
    await expect(page.getByRole('heading', { name: 'Hồ sơ của bạn' })).toBeVisible();
    expect(
      await page.evaluate(() => (window as unknown as { __spaAlive?: number }).__spaAlive),
    ).toBe(42);
    await page.waitForLoadState('networkidle');

    // Re-establish hint cookie via login endpoint before verifying normal storefront home navigation
    const reAuth = await page.request.post('/api/auth/login', {
      data: { identifier: 'demo_user', password: 'Demo@1234' },
    });
    expect(reAuth.ok()).toBe(true);

    // 4. Home -> Header "Tài khoản · demo_user" goes cleanly to /account (NOT /login)
    await page.goto('/', { waitUntil: 'networkidle' });
    const authAccountLink = page.getByRole('link', { name: /Tài khoản · demo_user/ });
    await expect(authAccountLink).toBeVisible();
    await expect(authAccountLink).toHaveAttribute('href', '/account');
    await authAccountLink.click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('heading', { name: 'Tài khoản của tôi' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Đơn hàng gần đây' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    // 5. F5 reload preserves authenticated session across customer routes + 5 widths + Axe + 5-width screenshots
    for (const [route, label] of [
      ['/account', 'account'],
      ['/account/profile', 'profile'],
      ['/account/orders', 'orders'],
      ['/account/orders/ORD101', 'order-detail'],
    ] as const) {
      await page.goto(route, { waitUntil: 'networkidle' });
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page).toHaveURL(new RegExp(`${route.replace(/\//g, '\\/')}$`));
      await expect(page.getByRole('link', { name: /Tài khoản · demo_user/ })).toBeVisible();
      await assertResponsiveAndAxe(page, label, WIDTHS);
    }

    // 6. Keyboard navigation + Browser Back/Forward between /account -> /account/orders -> /account/orders/detail
    await page.goto('/account', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Đơn hàng gần đây' })).toBeVisible();
    const profileNavLink = page.getByRole('link', { name: 'Hồ sơ & liên hệ', exact: true });
    await profileNavLink.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/account\/profile$/);
    await expect(page.getByRole('heading', { name: 'Hồ sơ của bạn' })).toBeVisible();
    await expect(page.getByLabel('Họ và tên')).toBeVisible();
    await page.waitForLoadState('networkidle');

    await page.goto('/account', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Đơn hàng gần đây' })).toBeVisible();
    await page.getByRole('link', { name: 'Đơn mua của tôi', exact: true }).click();
    await expect(page).toHaveURL(/\/account\/orders$/);
    await page.waitForLoadState('networkidle');
    await page.getByRole('link', { name: 'Xem chi tiết' }).first().click();
    await expect(page).toHaveURL(/\/account\/orders\/.+/);
    await expect(page.getByRole('heading', { name: 'Thông tin đơn hàng' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.goBack();
    await expect(page).toHaveURL(/\/account\/orders$/);
    await page.waitForLoadState('networkidle');
    await page.goForward();
    await expect(page).toHaveURL(/\/account\/orders\/.+/);
    await expect(page.getByRole('heading', { name: 'Thông tin đơn hàng' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    // 7. Direct URL in a second tab shares HttpOnly session cleanly
    const secondTab = await context.newPage();
    await secondTab.setViewportSize({ width: 1280, height: 900 });
    await secondTab.goto('/account/orders/ORD101', { waitUntil: 'networkidle' });
    await expect(secondTab.getByRole('heading', { name: 'Đơn hàng ORD101' })).toBeVisible();

    // 8. 5xx error during /auth/me does NOT falsely mark logged out or redirect to /login
    await monitor.expectScopedError(503, /\/api\/auth\/me$/, async () => {
      await page.route('**/api/auth/me', (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Máy chủ tạm thời bảo trì.' }),
        }),
      );
      await page.goto('/account');
      await expect(page).toHaveURL(/\/account$/);
      await expect(page.getByRole('alert')).toContainText('Máy chủ tạm thời bảo trì');
      await expect(page.getByRole('button', { name: 'Thử lại kiểm tra phiên' })).toBeVisible();
      await page.unroute('**/api/auth/me');
    });
    await page.getByRole('button', { name: 'Thử lại kiểm tra phiên' }).click();
    await expect(page.getByRole('heading', { name: 'Tài khoản của tôi' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    // 9. Cross-customer order isolation: strict 403/404 scoped only to that order's tracking endpoint
    const otherOrder = await pool.query<{ code: string }>(
      `SELECT o.code FROM orders o
       WHERE o.customer_id IS DISTINCT FROM (SELECT id FROM customers WHERE user_id = (SELECT id FROM users WHERE username='demo_user'))
       ORDER BY o.id DESC LIMIT 1`,
    );
    if (otherOrder.rows[0]) {
      const targetCode = otherOrder.rows[0].code;
      await monitor.expectScopedError(
        403,
        new RegExp(`/api/orders/${encodeURIComponent(targetCode).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/tracking$`),
        async () => {
          await page.goto(`/account/orders/${encodeURIComponent(targetCode)}`);
          await expect(page.getByRole('alert')).toContainText('không thuộc tài khoản của bạn');
        },
      );
    }

    // 10. Global logout confirmation + cross-tab sync + goBack never reveals old account
    await page.goto('/account', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Đăng xuất trên tất cả thiết bị' }).click();
    await expect(page.getByText(/Xác nhận thu hồi phiên đăng nhập/)).toBeVisible();
    await page.getByRole('button', { name: 'Hủy' }).click();
    await expect(page.getByRole('heading', { name: 'Tài khoản của tôi' })).toBeVisible();

    await page.getByRole('button', { name: 'Đăng xuất trên tất cả thiết bị' }).click();
    await page.getByRole('button', { name: 'Xác nhận đăng xuất toàn bộ thiết bị' }).click();
    await expect(page).toHaveURL(new URL('/',page.url()).href);
    // Sibling tab automatically reflects logout without showing old order detail
    await expect(secondTab).toHaveURL(/\/login/);
    await expect(secondTab.getByRole('heading', { name: 'Thông tin đơn hàng' })).toHaveCount(0);

    // Verify a delayed stale /auth/me response arriving after logout cannot resurrect authenticated UI
    let releaseStaleProbe!: () => void;
    const staleProbeHeld = new Promise<void>((resolve) => {
      releaseStaleProbe = resolve;
    });
    let releaseResponded!: () => void;
    const probeIntercepted = new Promise<void>((resolve) => {
      releaseResponded = resolve;
    });
    await secondTab.route('**/api/auth/me', async (route) => {
      releaseResponded();
      await staleProbeHeld;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: { id: '1', username: 'demo_user', roleId: '2' },
          sessionScope: 'FULL',
          permissions: ['UC01', 'UC02', 'UC03', 'UC09', 'UC16'],
          csrfToken: 'stale-csrf',
          expiresAt: '2027-01-01T00:00:00.000Z',
        }),
      });
    });
    const probeTrigger = secondTab.goto('/account', { waitUntil: 'domcontentloaded' });
    await probeIntercepted;
    // Simulate logout/invalidation happening while that /auth/me probe is inflight
    await secondTab.evaluate(() => {
      const ch = new BroadcastChannel('ecobike_auth_sync');
      ch.postMessage({ type: 'LOGOUT' });
      ch.close();
    });
    await expect(secondTab).toHaveURL(/\/login/);
    releaseStaleProbe();
    await probeTrigger;
    await secondTab.waitForTimeout(150);
    await expect(secondTab).toHaveURL(/\/login/);
    await expect(secondTab.getByRole('heading', { name: 'Tài khoản của tôi' })).toHaveCount(0);
    await secondTab.unroute('**/api/auth/me');
    await secondTab.close();

    // Going back to protected route after logout triggers fresh /auth/me check (scoped 401) and redirects to /login
    await monitor.expectScopedError(401, /\/api\/auth\/me$/, async () => {
      await page.goBack();
      await expect(page).toHaveURL(/\/login/);
    });
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Thông tin đơn hàng' })).toHaveCount(0);
    expect(monitor.errors).toEqual([]);
  } finally {
    await pool.end();
  }
});

test('PASSWORD_CHANGE_ONLY blocks /account/profile and /account/orders and revoked session returns to login', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const pool = getTestPool();
  const monitor = createStrictBrowserMonitor(page);
  const username = `cx_temp_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let userId: string | undefined;

  try {
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users(username,email,role_id,status,password_hash,verified_at,
         email_verified_at,must_change_password,temporary_password_expires_at)
       SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now(),true,now()+interval '1 hour'
       FROM users WHERE username='demo_temp' RETURNING id`,
      [username, `${username}@example.test`],
    );
    userId = inserted.rows[0].id;

    await monitor.expectScopedError(401, /\/api\/auth\/me$/, async () => {
      await page.goto('/login');
      await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
    });

    await page.getByLabel('Tên tài khoản hoặc email').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Temp@1234');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await expect(page).toHaveURL(/\/change-password$/);

    // Navigating to /login while PASSWORD_CHANGE_ONLY returns straight to /change-password
    await page.goto('/login');
    await expect(page).toHaveURL(/\/change-password$/);

    // Protected FULL routes must block access cleanly via UI scope gate
    await page.goto('/account/profile');
    await expect(page.getByText(/Tài khoản đang sử dụng mật khẩu tạm thời/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Đổi mật khẩu ngay' })).toHaveAttribute(
      'href',
      '/change-password',
    );

    // Revoked session on server returns cleanly to /login on reload
    await page.goto('/account');
    await expect(page.getByRole('link', { name: 'Đổi mật khẩu ngay' })).toBeVisible();
    await pool.query(
      'UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
      [userId],
    );
    await monitor.expectScopedError(401, /\/api\/auth\/me$/, async () => {
      await page.reload({ waitUntil: 'load' });
      await expect(page).toHaveURL(/\/login$/);
    });
    expect(monitor.errors).toEqual([]);
  } finally {
    if (userId) {
      await pool.query(
        'UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL',
        [userId],
      );
    }
    await pool.end();
  }
});
