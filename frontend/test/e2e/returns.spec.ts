import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { auditAccessibility } from './helpers/accessibility';

const { Pool } = createRequire(import.meta.url)('pg');
const widths = [390, 768, 1024, 1440, 1920];

async function guard(page: Page) {
  expect(process.env.DB_NAME ?? '').toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['localhost', '127.0.0.1']).toContain(process.env.DB_HOST);
  expect((await (await page.request.get('/api/health/database')).json()).database.database).toBe(
    process.env.DB_NAME,
  );
}

async function login(page: Page, actor: string) {
  await guard(page);
  const res = await page.request.post('/api/auth/login', {
    data: { identifier: `demo_${actor}`, password: 'Demo@1234' },
  });
  expect(res.status()).toBe(200);
}

async function captureWidths(page: Page, prefix: string) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await auditAccessibility(page, width);
    await page.screenshot({ path: `../test-results/${prefix}-${width}.png`, fullPage: true });
  }
}

test('UC15 -> UC25 -> UC51 -> UC25 QC return flow works end-to-end across 5 viewports with zero axe/console errors', async ({
  page,
}) => {
  test.setTimeout(240000);
  await guard(page);

  const db = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('requestfailed', (r) => errors.push(r.url()));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });

  try {
    const sku = `E2ERET_${randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase()}`;
    const prod = (
      await db.query(
        `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
           list_price,cost_price_reference,warranty_months,battery_warranty_months,
           warranty_policy_version,status,description,color)
         SELECT $1,'Xe E2E Đổi Trả','VEHICLE',category_id,brand_id,vehicle_type_id,
           10000000,7000000,warranty_months,battery_warranty_months,
           warranty_policy_version,'ACTIVE',description,color
         FROM products WHERE status='ACTIVE' AND product_kind='VEHICLE' ORDER BY id LIMIT 1 RETURNING id::text AS id`,
        [sku],
      )
    ).rows[0];
    await db.query(
      'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,1,0,0,1)',
      [prod.id],
    );
    const frame = `E2ERFRM-${randomUUID().slice(0, 6).toUpperCase()}`;
    const unit = (
      await db.query(
        "INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost) VALUES ($1,$2,'AVAILABLE',7000000) RETURNING id::text AS id",
        [prod.id, frame],
      )
    ).rows[0];
    const cust = (
      await db.query(
        "SELECT c.id::text AS id FROM customers c JOIN users u ON u.id=c.user_id WHERE u.username='demo_user'",
      )
    ).rows[0];

    // Seed completed POS sale via real API so inventory & ledger match
    await login(page, 'sales');
    const me = await (await page.request.get('/api/auth/me')).json();
    const draftRes = await page.request.post('/api/pos/drafts', {
      headers: { 'X-CSRF-Token': me.csrfToken, 'Idempotency-Key': randomUUID() },
      data: {
        customerId: cust.id,
        items: [{ productId: prod.id, quantity: 1 }],
        manualDiscountAmount: '0.00',
      },
    });
    expect(draftRes.status()).toBe(201);
    const draft = await draftRes.json();

    const coRes = await page.request.post('/api/pos/orders', {
      headers: { 'X-CSRF-Token': me.csrfToken, 'Idempotency-Key': randomUUID() },
      data: {
        draftId: draft.id,
        expectedVersion: draft.version,
        quoteHash: draft.quoteHash,
        paymentMethod: 'CASH',
        paid: true,
        issueInvoice: true,
        vehicleAssignments: [{ productId: prod.id, vehicleUnitId: unit.id }],
      },
    });
    expect(coRes.status()).toBe(201);
    const order = await coRes.json();

    // 1. Customer opens Track Order -> looks up order -> links to CustomerReturnPage (/returns/new) & submits UC15
    await login(page, 'user');
    await page.goto(`/track-order?code=${encodeURIComponent(order.orderCode)}`);
    await page.getByRole('button', { name: 'Tra cứu', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Yêu cầu đổi trả đơn này (UC15)' })).toBeVisible();
    await page.getByRole('link', { name: 'Yêu cầu đổi trả đơn này (UC15)' }).click();
    await expect(page.getByRole('heading', { name: 'Yêu cầu đổi trả sản phẩm' })).toBeVisible();
    await expect(page.getByText(/Trong hạn chính sách/)).toBeVisible();

    await captureWidths(page, 'uc15-return');

    await page.getByLabel('Lý do đổi trả').fill('Khách hàng kiểm tra lại nhu cầu tại nhà');
    await page.getByRole('button', { name: 'Gửi yêu cầu đổi trả', exact: true }).click();
    await expect(page.getByText(/Đã tạo yêu cầu đổi trả RET/)).toBeVisible();
    const noticeText = await page.getByText(/Đã tạo yêu cầu đổi trả RET/).innerText();
    const returnId = noticeText.match(/RET(\d+)/)?.[1];
    expect(returnId).toBeTruthy();

    // 2. Sales staff opens StaffReturnsPage -> opens detail -> receives UC25 into quarantine
    await login(page, 'sales');
    await page.goto(`/management/returns/${returnId}`);
    await expect(page.getByRole('heading', { name: new RegExp(`Phiếu RET${returnId}`) })).toBeVisible();
    await page.getByRole('button', { name: 'Xác nhận tiếp nhận & cách ly', exact: true }).click();
    await expect(page.getByText(/Đã tiếp nhận hàng trả vào cách ly/)).toBeVisible();

    // 3. Manager opens detail, checks 5 widths, and approves UC51
    await login(page, 'manager');
    await page.goto(`/management/returns/${returnId}`);
    await expect(page.getByRole('heading', { name: 'Phê duyệt đổi trả thông thường (UC51)' })).toBeVisible();
    await captureWidths(page, 'uc25-staff-return');

    await page.getByLabel('Lý do quyết định').fill('Đúng chính sách, đầy đủ chứng từ và số khung');
    await page.getByRole('button', { name: 'Xác nhận quyết định UC51', exact: true }).click();
    await expect(page.getByText(/Đã ghi nhận quyết định Manager: APPROVED/)).toBeVisible();

    // 4. Sales/Warehouse opens StaffReturnsPage -> detail, finishes UC25 QC (RESTOCKABLE) and verifies settlement links
    await login(page, 'sales');
    await page.goto('/management/returns');
    await expect(page.getByRole('link', { name: `Xử lý phiếu #${returnId}` })).toBeVisible();
    await page.getByRole('link', { name: `Xử lý phiếu #${returnId}` }).click();
    await expect(page.getByRole('heading', { name: 'Kiểm tra QC hàng đổi trả (UC25)' })).toBeVisible();
    await page.getByLabel('Ghi chú kết quả kiểm tra QC').fill('Đã kiểm tra lại xe nguyên vẹn đạt chuẩn');
    await page.getByRole('button', { name: 'Hoàn tất kiểm tra QC', exact: true }).click();
    await expect(page.getByText(/Đã hoàn tất kiểm tra QC đổi trả: COMPLETED/)).toBeVisible();
    await expect(page.getByRole('link', { name: /Lập chứng từ điều chỉnh UC22/ })).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await db.end();
  }
});
