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

test('UC18 -> UC17 -> UC33 -> UC34 -> UC57 warranty and exception flow across 5 widths with zero axe/console errors', async ({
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
    const sku = `E2EWAR_${randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase()}`;
    const prod = (
      await db.query(
        `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
           list_price,cost_price_reference,warranty_months,battery_warranty_months,
           warranty_policy_version,status,description,color)
         SELECT $1,'Xe Điện E2E Bảo Hành','VEHICLE',category_id,brand_id,vehicle_type_id,
           12000000,8000000,warranty_months,battery_warranty_months,
           COALESCE(warranty_policy_version,'DEMO-V1'),'ACTIVE',description,color
         FROM products WHERE status='ACTIVE' AND product_kind='VEHICLE' ORDER BY id LIMIT 1 RETURNING id::text AS id`,
        [sku],
      )
    ).rows[0];
    await db.query(
      'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,1,0,0,1)',
      [prod.id],
    );
    const frame = `E2EWAR-${randomUUID().slice(0, 6).toUpperCase()}`;
    const unit = (
      await db.query(
        "INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost) VALUES ($1,$2,'AVAILABLE',8000000) RETURNING id::text AS id",
        [prod.id, frame],
      )
    ).rows[0];
    const whUser = (await db.query("SELECT id::text AS id FROM users WHERE username='demo_warehouse'")).rows[0].id;
    await db.query(
      `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
         source_type,source_id,operation_key,actor_id)
       VALUES ($1,$2,'PURCHASE_RECEIPT',1,8000000,'TEST_FIXTURE',$3,$4,$5)`,
      [prod.id, unit.id, prod.id, `e2e-war-init:${prod.id}`, whUser],
    );

    const cust = (
      await db.query(
        "SELECT c.id::text AS id FROM customers c JOIN users u ON u.id=c.user_id WHERE u.username='demo_user'",
      )
    ).rows[0];

    await login(page, 'sales');
    const me = await (await page.request.get('/api/auth/me')).json();
    const draftRes = await page.request.post('/api/pos/drafts', {
      headers: { 'X-CSRF-Token': me.csrfToken, 'Idempotency-Key': randomUUID() },
      data: { customerId: cust.id, items: [{ productId: prod.id, quantity: 1 }], manualDiscountAmount: '0.00' },
    });
    expect(draftRes.status()).toBe(201);
    const draft = await draftRes.json();

    const orderRes = await page.request.post('/api/pos/orders', {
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
    expect(orderRes.status()).toBe(201);

    // 1. Customer (demo_user) views warranty (UC18) & submits claim (UC17)
    await login(page, 'user');
    await page.goto(`/warranty/lookup?frame=${encodeURIComponent(frame)}`);
    await page.getByRole('heading', { name: 'Xe Điện E2E Bảo Hành' }).waitFor();
    await captureWidths(page, 'uc18-warranty');

    await page.getByRole('link', { name: 'Gửi yêu cầu bảo hành cho xe này' }).click();
    await page.getByRole('heading', { name: 'Gửi yêu cầu bảo hành' }).waitFor();
    await page.getByPlaceholder(/Pin tụt nhanh/i).fill('Còi và đèn pha chập chờn khi đi qua đoạn xóc');
    await page.getByRole('button', { name: 'Gửi yêu cầu bảo hành' }).click();
    await page.getByText(/Đã gửi yêu cầu bảo hành WR/i).waitFor();

    const wr = (
      await db.query('SELECT id::text AS id, code FROM warranty_requests WHERE vehicle_unit_id = $1 ORDER BY id DESC LIMIT 1', [
        unit.id,
      ])
    ).rows[0];

    // 2. Technician (demo_tech) handles UC33 -> UC34 -> escalates UC57
    await login(page, 'tech');
    await page.goto(`/management/warranties/${wr.id}`);
    await page.getByRole('heading', { name: `Yêu cầu bảo hành ${wr.code}` }).waitFor();
    await page.getByPlaceholder(/Thân vỏ trầy nhẹ/i).fill('Khung xe sạch, giắc đèn có dấu hiệu lỏng');
    await page.getByRole('button', { name: /Xác nhận tiếp nhận xe/i }).click();
    await page.getByText(new RegExp(`Đã tiếp nhận xe cho phiếu ${wr.code}`, 'i')).waitFor();

    await page.getByLabel(/Bộ phận hư hỏng/i).selectOption('OTHER');
    await page.getByPlaceholder(/Đo nội trở cell pin/i).fill('Kiểm tra dây tín hiệu công tắc trầy do cạ gờ');
    await page.getByPlaceholder(/Lỗi cell pin/i).fill('Hạng mục ngoài phạm vi bảo hành tiêu chuẩn');
    await page.getByRole('button', { name: /Lưu kết luận kiểm tra/i }).click();
    await page.getByText(/Đã lưu đánh giá kỹ thuật UC34/i).waitFor();
    await captureWidths(page, 'uc34-warranty-staff');

    await page.getByPlaceholder(/hết hạn bảo hành pin/i).fill('Đề xuất Owner duyệt hỗ trợ thay dây do khách vừa mua xe');
    await page.getByPlaceholder('VD: 1500000').fill('450000');
    await page.getByRole('button', { name: /Trình Owner duyệt ngoại lệ/i }).click();
    await page.getByText(/Đã trình ngoại lệ #/i).waitFor();

    const approvalId = (
      await db.query(
        "SELECT approval_id::text AS approval_id FROM warranty_requests WHERE id = $1",
        [wr.id],
      )
    ).rows[0].approval_id;

    // 3. Owner (demo_owner) decides UC57 exception without overwriting technical conclusion
    await login(page, 'owner');
    await page.goto(`/management/after-sales-exceptions/${approvalId}`);
    await page.getByRole('heading', { name: `Hồ sơ ngoại lệ #${approvalId}` }).waitFor();
    await captureWidths(page, 'uc57-exception');

    await page.getByLabel(/Trách nhiệm chi phí/i).selectOption('CUSTOMER_SHARED');
    await page.getByPlaceholder(/căn cứ thương mại/i).fill('Chấp thuận hỗ trợ chia sẻ chi phí thay công tắc');
    await page.getByRole('button', { name: /Xác nhận quyết định UC57/i }).click();
    await page.getByText(new RegExp(`Đã lưu quyết định ngoại lệ #${approvalId} \\(APPROVED\\)`, 'i')).waitFor();

    const checkWr = (
      await db.query('SELECT eligibility_status FROM warranty_requests WHERE id = $1', [wr.id])
    ).rows[0];
    expect(checkWr.eligibility_status).toBe('INELIGIBLE');
    expect(errors).toEqual([]);
  } finally {
    await db.end();
  }
});
