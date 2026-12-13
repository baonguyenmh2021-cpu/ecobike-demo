import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { monitor, poolFor } from './helpers/account-acceptance';
import { auditAccessibility } from './helpers/accessibility';

test('committed PO submission with lost response requires reload, preserves one approval and cannot resubmit', async ({ page }) => {
  test.setTimeout(120_000);
  const pool = await poolFor(page), watch = monitor(page);
  try {
    expect((await page.request.post('/api/auth/login', { data: { identifier: 'demo_warehouse', password: 'Demo@1234' } })).status()).toBe(200);
    const me = await (await page.request.get('/api/auth/me')).json();
    const optionsResponse = await page.request.get('/api/purchase-orders/options');
    expect(optionsResponse.status()).toBe(200);
    const options = await optionsResponse.json();
    expect(Boolean(options.products[0]?.id && options.suppliers[0]?.id)).toBe(true);
    const created = await page.request.post('/api/purchase-orders', {
      headers: { 'X-CSRF-Token': me.csrfToken, 'Idempotency-Key': randomUUID() },
      data: { supplierId: options.suppliers[0].id, lines: [{ productId: options.products[0].id, quantity: 1, unitCost: '1000.00' }] },
    });
    expect(created.status()).toBe(201); const { id } = await created.json();
    await page.goto(`/management/purchase-orders/${id}`, { waitUntil: 'networkidle' });
    const button = page.getByRole('button', { name: 'Trình duyệt đơn nhập', exact: true });
    await expect(button).toBeEnabled();
    let requests = 0, release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith(`/purchase-orders/${id}/submit`)) requests++; });
    let committed!: () => void, failed!: (cause: unknown) => void;
    const serverDone = new Promise<void>((resolve, reject) => { committed = resolve; failed = reject; });
    const pattern = `**/api/purchase-orders/${id}/submit`;
    await page.route(pattern, async (route) => {
      try {
        expect((await route.fetch({ maxRetries: 0, maxRedirects: 0 })).status()).toBe(201);
        committed(); await gate;
      } catch (cause) { failed(cause); } finally { await route.abort('failed'); }
    });
    await watch.step('abort', 'POST', new RegExp(`/api/purchase-orders/${id}/submit$`), async () => {
      try {
        await button.click(); await serverDone;
        await button.evaluate((element) => { element.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      } finally { release(); }
      await expect(page.getByRole('alert')).toContainText('Tải lại đơn để kiểm tra kết quả');
      await expect(page.getByRole('alert')).toContainText('Chưa nhận được kết quả thao tác.');
      await page.waitForLoadState('networkidle');
    });
    await page.unroute(pattern);
    await expect(button).toBeDisabled(); expect(requests).toBe(1);
    const snapshot = async () => (await pool.query(`SELECT p.status,p.version,p.total_amount::text,
      (SELECT count(*)::int FROM approval_requests a WHERE a.ref_id=p.id AND a.ref_type='purchase_orders' AND a.approval_type='PURCHASE_ORDER') AS approvals
      FROM purchase_orders p WHERE p.id=$1`, [id])).rows[0];
    const before = await snapshot();
    expect(before).toEqual({ status: 'SUBMITTED', version: 2, total_amount: '1000.00', approvals: 1 });
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await auditAccessibility(page, width);
      await page.screenshot({ path: `../test-results/procurement-recovery-${width}.png`, fullPage: true });
    }
    await page.getByRole('button', { name: 'Tải lại', exact: true }).click();
    await expect(page.getByText('Đang chờ quyết định duyệt. Đơn chưa được gửi nhà cung cấp.')).toBeVisible();
    await expect(button).toHaveCount(0);
    expect(await snapshot()).toEqual(before); expect(requests).toBe(1); expect(watch.errors).toEqual([]);
  } finally { await pool.end(); }
});
