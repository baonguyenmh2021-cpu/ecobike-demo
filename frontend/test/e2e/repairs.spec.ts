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

test('UC35 -> UC36 -> UC37 repair tickets, parts issue/return, and progress across 5 widths with zero axe/console errors', async ({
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
    const whUser = (await db.query("SELECT id::text AS id FROM users WHERE username='demo_warehouse'")).rows[0].id;
    const cust = (
      await db.query(
        "SELECT c.id::text AS id FROM customers c JOIN users u ON u.id=c.user_id WHERE u.username='demo_user'",
      )
    ).rows[0];

    // Seed vehicle product + unit + POS purchase
    const vSku = `E2EREPV_${randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase()}`;
    const vProd = (
      await db.query(
        `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
           list_price,cost_price_reference,warranty_months,battery_warranty_months,
           warranty_policy_version,status,description,color)
         SELECT $1,'Xe Điện E2E Sửa Chữa','VEHICLE',category_id,brand_id,vehicle_type_id,
           13000000,9000000,warranty_months,battery_warranty_months,
           COALESCE(warranty_policy_version,'DEMO-V1'),'ACTIVE',description,color
         FROM products WHERE status='ACTIVE' AND product_kind='VEHICLE' ORDER BY id LIMIT 1 RETURNING id::text AS id`,
        [vSku],
      )
    ).rows[0];
    await db.query(
      'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,1,0,0,1)',
      [vProd.id],
    );
    const frame = `E2EREP-${randomUUID().slice(0, 6).toUpperCase()}`;
    const unit = (
      await db.query(
        "INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost) VALUES ($1,$2,'AVAILABLE',9000000) RETURNING id::text AS id",
        [vProd.id, frame],
      )
    ).rows[0];
    await db.query(
      `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
         source_type,source_id,operation_key,actor_id)
       VALUES ($1,$2,'PURCHASE_RECEIPT',1,9000000,'TEST_FIXTURE',$3,$4,$5)`,
      [vProd.id, unit.id, vProd.id, `e2e-repv:${vProd.id}`, whUser],
    );

    // Seed spare accessory part
    const pSku = `E2EPK_${randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase()}`;
    const accProd = (
      await db.query(
        `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
           list_price,cost_price_reference,status,description,color)
         SELECT $1,'Cụm Công Tắc E2E','ACCESSORY',category_id,brand_id,NULL,
           250000,140000,'ACTIVE',description,color
         FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1 RETURNING id::text AS id`,
        [pSku],
      )
    ).rows[0];
    await db.query(
      `INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,
         average_unit_cost,min_quantity) VALUES ($1,6,0,0,140000,2)`,
      [accProd.id],
    );
    await db.query(
      `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
         source_type,source_id,operation_key,actor_id)
       VALUES ($1,NULL,'PURCHASE_RECEIPT',6,140000,'TEST_FIXTURE',$2,$3,$4)`,
      [accProd.id, accProd.id, `e2e-repacc:${accProd.id}`, whUser],
    );

    // Complete POS purchase so warranty activates cleanly
    await login(page, 'sales');
    const sMe = await (await page.request.get('/api/auth/me')).json();
    const dRes = await page.request.post('/api/pos/drafts', {
      headers: { 'X-CSRF-Token': sMe.csrfToken, 'Idempotency-Key': randomUUID() },
      data: { customerId: cust.id, items: [{ productId: vProd.id, quantity: 1 }], manualDiscountAmount: '0.00' },
    });
    expect(dRes.status()).toBe(201);
    const draft = await dRes.json();
    const oRes = await page.request.post('/api/pos/orders', {
      headers: { 'X-CSRF-Token': sMe.csrfToken, 'Idempotency-Key': randomUUID() },
      data: {
        draftId: draft.id,
        expectedVersion: draft.version,
        quoteHash: draft.quoteHash,
        paymentMethod: 'CASH',
        paid: true,
        issueInvoice: true,
        vehicleAssignments: [{ productId: vProd.id, vehicleUnitId: unit.id }],
      },
    });
    expect(oRes.status()).toBe(201);

    // 1. Tech creates paid quote repair (UC35), records consent, starts IN_PROGRESS, issues & returns parts (UC36), logs QC_DONE + READY (UC37)
    await login(page, 'tech');
    await page.goto('/management/repairs');
    await page.getByRole('heading', { name: /Quản lý phiếu sửa chữa/i }).waitFor();

    await page.getByLabel('Số khung xe cần sửa').fill(frame);
    await page.getByLabel('Báo giá dự kiến ban đầu (VND)').fill('350000');
    await page.getByPlaceholder(/Hỏng bộ điều tốc/i).fill('Cụm tay ga không nhạy, cần vệ sinh và thay giắc');
    await page.getByRole('button', { name: /Lập phiếu sửa chữa \(UC35\)/i }).click();

    await page.getByRole('heading', { name: /Phiếu sửa chữa REP/i }).waitFor();
    await captureWidths(page, 'uc35-repair-quote');

    await page.getByPlaceholder(/ZALO-APPROVE-01/i).fill('SIGN-COUNTER-01');
    await page.getByRole('button', { name: /Xác nhận khách đồng ý báo giá/i }).click();
    await page.getByText(/Đã lưu xác nhận đồng ý báo giá/i).waitFor();

    await page.getByRole('button', { name: /Chuyển trạng thái → IN_PROGRESS/i }).click();
    await page.getByText(/sang trạng thái IN_PROGRESS/i).waitFor();

    await page.getByLabel('Chọn phụ tùng (ACCESSORY)').selectOption(accProd.id);
    await page.getByLabel('Số lượng xuất').fill('2');
    await page.getByRole('button', { name: /Xác nhận xuất phụ tùng/i }).click();
    await page.getByText(new RegExp(`Đã xuất 2 ${pSku}`, 'i')).waitFor();

    await page.getByRole('button', { name: /Hoàn phụ tùng về kho/i }).click();
    await page.getByText(new RegExp(`Đã hoàn 1 ${pSku} về kho`, 'i')).waitFor();
    await captureWidths(page, 'uc36-repair-parts');

    await page.getByLabel('Trạng thái mốc tiến độ').selectOption('QC_DONE');
    await page.getByPlaceholder(/Đã kiểm tra chạy thử/i).fill('Kiểm tra QC tay ga mượt và an toàn');
    await page.getByPlaceholder(/BAT-OLD-001/i).fill('SW-OLD-01');
    await page.getByPlaceholder(/BAT-NEW-009/i).fill('SW-NEW-02');
    await page.getByRole('button', { name: /Cập nhật tiến độ sửa chữa \(UC37\)/i }).click();
    await page.getByText(/Đã ghi mốc tiến độ QC_DONE/i).waitFor();

    await page.getByRole('button', { name: /Chuyển trạng thái → READY/i }).click();
    await page.getByText(/sang trạng thái READY/i).waitFor();

    // Check customer UC18 view shows repair progress cleanly with zero errors
    await login(page, 'user');
    await page.goto(`/warranty/lookup?frame=${encodeURIComponent(frame)}`);
    await page.getByText(/Tiến độ sửa chữa/i).waitFor();
    await page.getByText(/Kiểm tra QC tay ga mượt và an toàn/i).waitFor();

    expect(errors).toEqual([]);
  } finally {
    await db.end();
  }
});
