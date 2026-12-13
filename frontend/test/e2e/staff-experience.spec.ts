import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { auditAccessibility } from './helpers/accessibility';

const ALL_WIDTHS = [390, 768, 1024, 1440, 1920] as const;

interface ExpectedErrorRule {
  status: number;
  urlPattern: RegExp;
  used: boolean;
}

function createStrictMonitor(page: Page) {
  const errors: string[] = [];
  let expectedRules: ExpectedErrorRule[] = [];

  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('requestfailed', (req) =>
    errors.push(`requestfailed: ${req.url()} (${req.failure()?.errorText ?? 'unknown'})`),
  );
  page.on('response', (res) => {
    const status = res.status();
    if (status < 400) return;
    const url = res.url();
    const matched = expectedRules.find((r) => r.status === status && r.urlPattern.test(url));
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
      (r) => text.includes(`status of ${r.status}`) && (!locUrl || r.urlPattern.test(locUrl)),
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
      expect(rule.used, `Expected HTTP ${status} for ${urlPattern} did not trigger`).toBe(true);
    } finally {
      expectedRules = [];
    }
  }

  return { errors, expectScopedError };
}

function getTestPool(): Pool {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (
    !/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) ||
    !process.env.DB_PASSWORD
  ) {
    throw new Error('Staff-experience E2E requires isolated ecobike_test_codex_* database');
  }
  return new Pool({
    host: dbHost,
    port: Number(process.env.DB_PORT ?? 5432),
    database: dbName,
    user: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD,
  });
}

async function assertWidthsAndScreenshots(
  page: Page,
  label: string,
  widths: readonly number[] = ALL_WIDTHS,
) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 920 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow, `${label} horizontal overflow at ${width}px`).toBe(false);
    await auditAccessibility(page, width);
    await page.screenshot({
      path: `../test-results/staff-p1-${label}-${width}.png`,
      fullPage: true,
    });
  }
}

async function uiLogin(
  page: Page,
  monitor: ReturnType<typeof createStrictMonitor>,
  identifier: string,
  password: string,
  redirectQuery = '',
) {
  await page.setViewportSize({ width: 1440, height: 920 });
  await monitor.expectScopedError(401, /\/api\/auth\/me$/, async () => {
    await page.goto(redirectQuery ? `/login${redirectQuery}` : '/login', {
      waitUntil: 'networkidle',
    });
    await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
  });
  await page.getByLabel('Tên tài khoản hoặc email').fill(identifier);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
}

test.beforeEach(async ({ request }) => {
  for (const key of [
    'INVENTORY_ALERT_WORKER_ENABLED',
    'PRICING_WORKER_ENABLED',
    'HOLD_SWEEP_ENABLED',
    'NOTIFICATION_WORKER_ENABLED',
  ]) {
    expect(process.env[key]).toBe('false');
  }
  const health = await request.get('/api/health/database');
  expect(health.ok()).toBe(true);
  const body = (await health.json()) as { database: { database: string } };
  expect(body.database.database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
});

test('Phase 1 multi-role matrix: 7 staff roles land cleanly on /management, enforce permission boundaries, support /account & drawer focus, and pass 5-width Axe', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const monitor = createStrictMonitor(page);

  const roleSpecs = [
    {
      username: 'demo_sales',
      requiredLinks: ['Đơn online', 'Bán tại quầy (POS)', 'Khách hàng'],
      forbiddenLinks: ['Tài khoản', 'Nhật ký hệ thống', 'Duyệt giá & SKU', 'Xuất kho'],
      visitTool: { link: 'Đơn online', urlPart: /\/management\/orders$/ },
      widths: ALL_WIDTHS,
      screenshotLabel: 'sales-workspace',
    },
    {
      username: 'demo_warehouse',
      requiredLinks: ['Xuất kho', 'Vận chuyển', 'Kiểm kê kho'],
      forbiddenLinks: ['Đơn online', 'Thanh toán', 'Tài khoản', 'Duyệt kiểm kê'],
      widths: ALL_WIDTHS,
      screenshotLabel: 'warehouse-workspace',
    },
    {
      username: 'demo_accountant',
      requiredLinks: ['Thanh toán', 'Đối soát', 'Sổ thu chi', 'Giá vốn kiểm kê'],
      forbiddenLinks: ['Đơn online', 'Tài khoản', 'Duyệt kiểm kê', 'Tổng quan Owner'],
      widths: ALL_WIDTHS,
      screenshotLabel: 'accountant-workspace',
    },
    {
      username: 'demo_tech',
      requiredLinks: ['Bảo hành', 'Sửa chữa'],
      forbiddenLinks: ['Đơn online', 'Xuất kho', 'Thanh toán', 'Tài khoản'],
      widths: ALL_WIDTHS,
      screenshotLabel: 'tech-workspace',
    },
    {
      username: 'demo_manager',
      requiredLinks: ['Nhân viên', 'Khuyến mãi', 'Báo cáo doanh thu', 'Báo cáo tồn kho'],
      forbiddenLinks: ['Tổng quan Owner', 'Tài khoản', 'Nhật ký hệ thống'],
      widths: ALL_WIDTHS,
      screenshotLabel: 'manager-workspace',
    },
    {
      username: 'demo_owner',
      requiredLinks: [
        'Tổng quan Owner',
        'Duyệt giá & SKU',
        'Duyệt giảm giá',
        'Duyệt kiểm kê',
        'Đề xuất tài khoản',
      ],
      forbiddenLinks: ['Tài khoản', 'Nhật ký hệ thống', 'Đơn online', 'Thanh toán'],
      widths: ALL_WIDTHS,
      screenshotLabel: 'owner-workspace',
    },
    {
      username: 'demo_admin',
      requiredLinks: ['Tài khoản', 'Đề xuất tài khoản', 'Vai trò và phân quyền', 'Nhật ký hệ thống'],
      forbiddenLinks: ['Tổng quan Owner', 'Duyệt giá & SKU', 'Đơn online', 'Thanh toán'],
      widths: ALL_WIDTHS,
      screenshotLabel: 'admin-workspace',
    },
  ];

  for (const spec of roleSpecs) {
    await page.context().clearCookies();
    await uiLogin(page, monitor, spec.username, 'Demo@1234');
    await expect(page).toHaveURL(/\/management$/);
    await expect(page.getByText('Đang tải quyền truy cập…')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Khu vực làm việc' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.management-header-identity')).toContainText(`@${spec.username}`);

    const sidebar = page.locator('#management-sidebar-nav nav');
    for (const label of spec.requiredLinks) {
      await expect(
        sidebar.getByRole('link', { name: label, exact: true }),
        `${spec.username} missing ${label}`,
      ).toBeVisible();
    }
    for (const forbidden of spec.forbiddenLinks) {
      await expect(
        sidebar.getByRole('link', { name: forbidden, exact: true }),
        `${spec.username} should not see ${forbidden}`,
      ).toHaveCount(0);
    }

    await assertWidthsAndScreenshots(page, spec.screenshotLabel, spec.widths);

    // Navigate via sidebar click + verify breadcrumb on desktop
    if (spec.visitTool) {
      await page.setViewportSize({ width: 1440, height: 920 });
      await sidebar.getByRole('link', { name: spec.visitTool.link, exact: true }).click();
      await expect(page).toHaveURL(spec.visitTool.urlPart);
      await expect(page.getByRole('navigation', { name: 'Điều hướng phân cấp' })).toContainText(
        spec.visitTool.link,
      );
      await page.waitForLoadState('networkidle');
    }

    // Verify /account Staff Account view and StoreHeader shortcut for Sales & Owner
    if (spec.username === 'demo_sales' || spec.username === 'demo_owner') {
      await page.goto('/account', { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { name: 'Tài khoản nhân viên' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Vào khu vực làm việc' })).toHaveAttribute(
        'href',
        '/management',
      );
      await expect(
        page.getByText(/thu hồi toàn bộ phiên đang hoạt động trên mọi trình duyệt và thiết bị/i),
      ).toBeVisible();
      if (spec.username === 'demo_sales') {
        await assertWidthsAndScreenshots(page, 'sales-account', [390, 1440]);
      }

      await page.goto('/', { waitUntil: 'networkidle' });
      const headerWorkspaceLink = page
        .getByRole('navigation', { name: 'Điều hướng cửa hàng' })
        .getByRole('link', { name: 'Khu vực làm việc' });
      await expect(headerWorkspaceLink).toHaveAttribute('href', '/management');
    }
  }

  // Mobile drawer accessible open / Escape close / focus return at 390px
  await page.context().clearCookies();
  await uiLogin(page, monitor, 'demo_sales', 'Demo@1234');
  await expect(page).toHaveURL(/\/management$/);
  await page.waitForLoadState('networkidle');
  await page.setViewportSize({ width: 390, height: 844 });
  const menuBtn = page.getByRole('button', { name: 'Menu quản lý', includeHidden: true });
  await expect(menuBtn).toBeVisible();
  await expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
  await menuBtn.click();
  await expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
  const drawer = page.getByRole('dialog', { name: 'Menu khu vực làm việc' });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Đóng menu' })).toBeFocused();
  const firstDrawerLink = drawer.getByRole('link').first();
  const lastDrawerLink = drawer.getByRole('link').last();
  await firstDrawerLink.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(lastDrawerLink).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(firstDrawerLink).toBeFocused();
  await page.screenshot({ path: '../test-results/staff-p1-mobile-drawer-390.png', fullPage: true });
  await auditAccessibility(page, 390);
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(menuBtn).toBeFocused();

  expect(monitor.errors).toEqual([]);
});

test('Hybrid multi-role account, safe redirects, forbidden management access, 404 pages, PASSWORD_CHANGE_ONLY, 5xx retry, F5 & cross-tab logout', async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  const pool = getTestPool();
  const monitor = createStrictMonitor(page);

  const dbCheck = await pool.query<{ db: string }>('SELECT current_database() AS db');
  expect(dbCheck.rows[0]?.db).toBe(process.env.DB_NAME);

  const suffix = randomUUID().replace(/-/g, '').slice(0, 8);
  const hybridUser = `e2e_hybrid_${suffix}`;
  const hybridCode = `HYB_${suffix.toUpperCase()}`;
  const tempUser = `e2e_temp_${suffix}`;
  const createdUsernames: string[] = [];

  try {
    // 1. Seed a real isolated multi-area account (Customer + Sales Orders + Warehouse Issues)
    const passwordHash = await pool.query<{ hash: string }>(
      "SELECT password_hash AS hash FROM users WHERE username='demo_sales' LIMIT 1",
    );
    const hashValue = passwordHash.rows[0]!.hash;

    const roleRes = await pool.query<{ id: string }>(
      `INSERT INTO roles (code, name, is_abstract)
       VALUES ($1, $2, false)
       RETURNING id`,
      [hybridCode, `Hybrid Test ${suffix}`],
    );
    const roleId = roleRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, id FROM permissions WHERE code = ANY($2)`,
      [roleId, ['UC02', 'UC03', 'UC09', 'UC16', 'UC20', 'UC28']],
    );

    const hybUserRes = await pool.query<{ id: string }>(
      `INSERT INTO users (username, email, password_hash, role_id, status, failed_login_attempts, verified_at, email_verified_at)
       VALUES ($1, $2, $3, $4, 'ACTIVE', 0, now(), now())
       RETURNING id`,
      [hybridUser, `${hybridUser}@ecobike.test`, hashValue, roleId],
    );
    createdUsernames.push(hybridUser);
    await pool.query(
      `INSERT INTO customers (user_id, full_name, phone, email, verified_contact_at, phone_verified_at, email_verified_at)
       VALUES ($1, 'Khách Kết Hợp', '0909888777', $2, now(), now(), now())`,
      [hybUserRes.rows[0]!.id, `${hybridUser}@ecobike.test`],
    );

    // Hybrid login lands on /account multi-area chooser (never forcing single staff role)
    await uiLogin(page, monitor, hybridUser, 'Demo@1234');
    await expect(page).toHaveURL(/\/account$/);
    await expect(
      page.getByRole('heading', { name: 'Tài khoản & khu vực làm việc' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Vào khu vực làm việc' })).toHaveAttribute(
      'href',
      '/management',
    );
    await expect(page.getByRole('heading', { name: 'Đơn hàng gần đây' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await assertWidthsAndScreenshots(page, 'hybrid-account', [390, 1440]);

    await page.getByRole('link', { name: 'Vào khu vực làm việc' }).click();
    await expect(page).toHaveURL(/\/management$/);
    await page.waitForLoadState('networkidle');
    const sidebar = page.locator('#management-sidebar-nav nav');
    await expect(sidebar.getByRole('link', { name: 'Đơn online', exact: true })).toBeVisible();
    await expect(sidebar.getByRole('link', { name: 'Xuất kho', exact: true })).toBeVisible();

    // F5 reload preserves /management/orders & breadcrumb
    await sidebar.getByRole('link', { name: 'Đơn online', exact: true }).click();
    await expect(page).toHaveURL(/\/management\/orders$/);
    await page.waitForLoadState('networkidle');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page).toHaveURL(/\/management\/orders$/);
    await expect(page.getByRole('navigation', { name: 'Điều hướng phân cấp' })).toContainText(
      'Đơn online',
    );

    // 404 inside /management and global storefront 404
    await page.goto('/management/khong-ton-tai', { waitUntil: 'networkidle' });
    await expect(
      page.getByRole('heading', { name: 'Trang quản lý không tồn tại' }),
    ).toBeVisible();
    await assertWidthsAndScreenshots(page, 'management-404', [390, 1440]);

    await page.goto('/khong-ton-tai-ngoai-cua-hang', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Đường dẫn không tồn tại' })).toBeVisible();
    await assertWidthsAndScreenshots(page, 'store-404', [390, 1440]);

    // 503 error during /api/auth/me in /management retains session UI with retry
    await monitor.expectScopedError(503, /\/api\/auth\/me$/, async () => {
      await page.route('**/api/auth/me', (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Tạm thời gián đoạn.' }),
        }),
      );
      await page.goto('/management');
      await expect(page.getByRole('alert')).toContainText('Tạm thời gián đoạn');
      await expect(page.getByRole('button', { name: 'Thử lại kiểm tra phiên' })).toBeVisible();
      await page.unroute('**/api/auth/me');
    });
    await page.getByRole('button', { name: 'Thử lại kiểm tra phiên' }).click();
    await expect(page.getByRole('heading', { name: 'Khu vực làm việc' })).toBeVisible();
    await page.waitForLoadState('networkidle');

    // Cross-tab logout from /account clears management tab
    const mgmtTab = await context.newPage();
    await mgmtTab.goto('/management/orders', { waitUntil: 'networkidle' });
    await expect(mgmtTab.locator('.management-header-identity')).toContainText(`@${hybridUser}`);
    await page.goto('/account', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Đăng xuất trên tất cả thiết bị' }).click();
    await page.getByRole('button', { name: 'Xác nhận đăng xuất toàn bộ thiết bị' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(mgmtTab).toHaveURL(/\/login/);
    await mgmtTab.close();

    // 2. Customer hitting /management sees clear Forbidden card without loop
    await page.context().clearCookies();
    await uiLogin(page, monitor, 'demo_user', 'Demo@1234');
    await expect(page).toHaveURL(/\/account$/);
    await page.waitForLoadState('networkidle');
    await page.goto('/management', { waitUntil: 'networkidle' });
    await expect(
      page.getByRole('heading', { name: 'Không có quyền truy cập khu vực quản lý' }),
    ).toBeVisible();
    await assertWidthsAndScreenshots(page, 'forbidden', [390, 1440]);

    // 3. Safe internal redirect vs disallowed management redirect for demo_sales
    await page.context().clearCookies();
    await uiLogin(page, monitor, 'demo_sales', 'Demo@1234', '?redirect=%2Fmanagement%2Forders');
    await expect(page).toHaveURL(/\/management\/orders$/);
    await page.waitForLoadState('networkidle');

    await page.context().clearCookies();
    await uiLogin(page, monitor, 'demo_sales', 'Demo@1234', '?redirect=%2Fmanagement%2Fpricing');
    await expect(page).toHaveURL(/\/management$/);
    await page.waitForLoadState('networkidle');

    await page.context().clearCookies();
    await uiLogin(page, monitor, 'demo_sales', 'Demo@1234', '?redirect=https%3A%2F%2Fevil.example%2Fphish');
    await expect(page).toHaveURL(/\/management$/);
    await page.waitForLoadState('networkidle');

    // 4. PASSWORD_CHANGE_ONLY session cannot enter /management
    await page.context().clearCookies();
    await pool.query(
      `INSERT INTO users(username,email,role_id,status,password_hash,verified_at,
         email_verified_at,must_change_password,temporary_password_expires_at)
       SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now(),true,now()+interval '1 hour'
       FROM users WHERE username='demo_temp'`,
      [tempUser, `${tempUser}@example.test`],
    );
    createdUsernames.push(tempUser);

    await uiLogin(page, monitor, tempUser, 'Temp@1234');
    await expect(page).toHaveURL(/\/change-password$/);
    await page.goto('/management', { waitUntil: 'networkidle' });
    await expect(page).toHaveURL(/\/change-password$/);

    expect(monitor.errors).toEqual([]);
  } finally {
    if (createdUsernames.length > 0) {
      await pool.query(
        `UPDATE auth_sessions SET revoked_at = now()
         WHERE user_id IN (SELECT id FROM users WHERE username = ANY($1)) AND revoked_at IS NULL`,
        [createdUsernames],
      );
      await pool.query(
        `UPDATE users SET status = 'LOCKED' WHERE username = ANY($1)`,
        [createdUsernames],
      );
    }
    await pool.end();
  }
});
