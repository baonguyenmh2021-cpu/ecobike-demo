import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { auditAccessibility } from './helpers/accessibility';

const { revenueFixture } = createRequire(import.meta.url)(
  '../../../backend/test/helpers/revenue-fixture.cjs',
);
const { Workbook } = createRequire(import.meta.url)('exceljs');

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

test('UC59 Owner profit report and UC45 export match dashboard/finance, pass 5 widths & Axe, and isolate non-Owners', async ({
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

  let addedOwnerExport = false;
  const lockRbac = async (work: (client: any) => Promise<boolean>) => {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('ecobike:rbac-graph', 0))",
      );
      const out = await work(client);
      await client.query('COMMIT');
      return out;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  };

  try {
    expect((await page.request.get('/api/reports/profit')).status()).toBe(401);

    await login(page, 'owner');
    const me = await (await page.request.get('/api/auth/me')).json();
    const f = await revenueFixture(db, me.user.id, { returnCost: '61.50' });
    const before = await f.before();

    await page.goto(`/management/dashboard?from=${f.from}&to=${f.to}&channel=ALL`);
    const profitLink = page.getByRole('link', { name: 'Mở báo cáo lợi nhuận' });
    await expect(profitLink).toBeVisible();
    await profitLink.click();

    await expect(
      page.getByRole('heading', { name: 'Báo cáo lợi nhuận', exact: true }),
    ).toBeVisible();
    const metricsRegion = page.getByRole('region', { name: 'Chỉ số lợi nhuận tổng hợp' });
    await expect(metricsRegion.getByText('260.00 VND', { exact: true })).toBeVisible();
    await expect(metricsRegion.getByText('184.50 VND', { exact: true })).toBeVisible();
    await expect(metricsRegion.getByText('75.50 VND', { exact: true })).toBeVisible();
    await expect(metricsRegion.getByText('29.04%', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Chi phí vận hành: Chưa xác định. Lợi nhuận hoạt động: Chưa xác định.'),
    ).toBeVisible();

    // Without UC45, Owner sees read report cleanly without download buttons.
    await expect(page.getByRole('button', { name: 'Tải Excel' })).toHaveCount(0);

    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBe(true);
      await auditAccessibility(page, width);
      await page.screenshot({
        path: `test-results/uc59-profit-${width}.png`,
        fullPage: true,
      });
    }

    // Channel filter via keyboard updates to POS only (190.00 revenue, 123.00 COGS => 67.00 gross).
    await page.getByLabel('Kênh bán').selectOption('POS');
    await page.getByLabel('Kênh bán').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Xem lợi nhuận' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(metricsRegion.getByText('67.00 VND', { exact: true })).toBeVisible();

    expect(await f.before()).toEqual(before);

    // Temporarily grant UC45 to OWNER role to verify UC45 profit XLSX + PDF download UI cleanly.
    addedOwnerExport = await lockRbac(async (client) => {
      const roleId = (await client.query("SELECT id FROM roles WHERE code = 'OWNER'")).rows[0]
        .id;
      const permId = (
        await client.query("SELECT id FROM permissions WHERE code = 'UC45'")
      ).rows[0].id;
      const res = await client.query(
        'INSERT INTO role_permissions(role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING role_id',
        [roleId, permId],
      );
      return Boolean(res.rowCount);
    });

    await login(page, 'owner');
    await page.goto(`/management/reports/profit?from=${f.from}&to=${f.to}&channel=ALL`);
    await expect(page.getByRole('button', { name: 'Tải Excel' })).toBeVisible();
    // Unsaved select change must NOT affect applied export filters.
    await page.getByLabel('Kênh bán').selectOption('ONLINE');

    for (const label of ['Excel', 'PDF']) {
      const waitDownload = page.waitForEvent('download');
      await page.getByRole('button', { name: `Tải ${label}` }).click();
      const download = await waitDownload;
      expect(download.suggestedFilename()).toContain(`ecobike-profit-${f.from}-${f.to}-ALL`);
      expect(await download.failure()).toBeNull();
      const bytes = await readFile((await download.path())!);
      if (label === 'Excel') {
        const book = new Workbook();
        await book.xlsx.load(bytes);
        const summary = book.getWorksheet('Tổng hợp lợi nhuận');
        expect(summary.getCell('B4').value).toBe('260.00');
        expect(summary.getCell('B8').value).toBe('75.50');
        expect(String(summary.getCell('B10').value)).toMatch(/^Chưa khả dụng/);
      } else {
        expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
      }
    }

    // Manager and Accountant are refused UC59 & profit export.
    page.removeAllListeners('response');
    for (const actor of ['manager', 'accountant']) {
      await login(page, actor);
      expect((await page.request.get(`/api/reports/profit?from=${f.from}&to=${f.to}`)).status()).toBe(
        403,
      );
      expect(
        (
          await page.request.get(
            `/api/reports/profit/export?format=xlsx&from=${f.from}&to=${f.to}`,
          )
        ).status(),
      ).toBe(403);
      await page.goto(
        actor === 'manager' ? '/management/revenue-report' : '/management/finance-report',
      );
      await expect(page.getByRole('table').first()).toBeVisible();
      await expect(page.getByRole('link', { name: 'Báo cáo lợi nhuận' })).toHaveCount(0);
    }

    expect(errors).toEqual([]);
  } finally {
    if (addedOwnerExport) {
      await lockRbac(async (client) => {
        await client.query(
          "DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'OWNER') AND permission_id = (SELECT id FROM permissions WHERE code = 'UC45')",
        );
        return true;
      });
    }
    await db.end();
  }
});
