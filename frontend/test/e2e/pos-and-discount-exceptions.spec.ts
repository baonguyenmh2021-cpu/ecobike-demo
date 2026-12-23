import { expect, test, request as apiRequests, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { auditAccessibility } from './helpers/accessibility';

const { Pool } = createRequire(import.meta.url)('pg');
const widths = [390, 768, 1024, 1440, 1920];

async function guard(page: Page) {
  expect(process.env.DB_NAME ?? '').toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['localhost', '127.0.0.1']).toContain(process.env.DB_HOST);
  for (const key of ['INVENTORY_ALERT_WORKER_ENABLED','PRICING_WORKER_ENABLED','HOLD_SWEEP_ENABLED','NOTIFICATION_WORKER_ENABLED']) expect(process.env[key]).toBe('false');
  expect((await (await page.request.get('/api/health/database')).json()).database.database).toBe(process.env.DB_NAME);
}

async function login(page: Page, actor: string) {
  await guard(page);
  expect(
    (await page.request.post('/api/auth/login', { data: { identifier: `demo_${actor}`, password: 'Demo@1234' } })).status(),
  ).toBe(200);
}

async function captureWidths(page: Page, prefix: string) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await auditAccessibility(page, width);
    await page.screenshot({ path: `../test-results/${prefix}-${width}.png`, fullPage: true });
  }
}

test('UC21 -> UC56 -> UC21 POS draft persists across logout, Owner approves excess discount, and POS completes sale + invoice at 5 widths', async ({ page }) => {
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

  let originalPolicy: { maxAmount: string; maxPercent: string } | undefined;
  const policyOrigin=process.env.ECOBIKE_API_PROXY_TARGET??'';
  const policyUrl=new URL(policyOrigin);
  expect(['127.0.0.1','localhost']).toContain(policyUrl.hostname);
  expect(policyUrl.protocol).toBe('http:');
  const policyApi=await apiRequests.newContext({baseURL:policyOrigin});
  async function configurePolicy(maxAmount: string, maxPercent: string, reason: string) {
    expect((await db.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);
    expect((await(await policyApi.get('/api/health/database')).json()).database.database).toBe(process.env.DB_NAME);
    // Fixture restoration must survive a frontend dev-server failure. This is
    // still the actual Owner/CSRF/version API, through the explicit test backend.
    expect((await policyApi.post('/api/auth/login',{data:{identifier:'demo_owner',password:'Demo@1234'}})).status()).toBe(200);
    const session = await (await policyApi.get('/api/auth/me')).json();
    const current = await (await policyApi.get('/api/discount-exceptions/policy')).json();
    if (!originalPolicy) originalPolicy = { maxAmount: current.maxAmount, maxPercent: current.maxPercent };
    expect((await policyApi.put('/api/discount-exceptions/policy', {
      headers: { 'X-CSRF-Token': session.csrfToken, 'Idempotency-Key': randomUUID() },
      data: { maxAmount, maxPercent, expectedMaxAmount: current.maxAmount, expectedMaxPercent: current.maxPercent, reason },
    })).status()).toBe(200);
  }
  try {
    // The test must establish the excess-discount condition explicitly; retained
    // test configuration is not necessarily the original seed threshold.
    await configurePolicy('300000.00', '10.00', 'Browser acceptance configures explicit excess-discount threshold');
    const sku = `E2EPOS_${randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase()}`;
    const frame = `E2EFRM-${randomUUID().slice(0, 6).toUpperCase()}`;
    let prod!: { id: string };
    const fixture = await db.connect();
    try {
    expect((await fixture.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);
    await fixture.query('BEGIN');
    prod = (
      await fixture.query(
        `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
           list_price,cost_price_reference,warranty_months,battery_warranty_months,
           warranty_policy_version,status,description,color)
         SELECT $1,'Xe E2E POS','VEHICLE',category_id,brand_id,vehicle_type_id,
           10000000,7000000,warranty_months,battery_warranty_months,
           warranty_policy_version,'ACTIVE',description,color
         FROM products WHERE status='ACTIVE' AND product_kind='VEHICLE' ORDER BY id LIMIT 1 RETURNING id::text AS id`,
        [sku],
      )
    ).rows[0];
    await fixture.query(
      'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,1,0,0,1)',
      [prod.id],
    );
    const unit = (await fixture.query(
      "INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost) VALUES ($1,$2,'AVAILABLE',7000000) RETURNING id",
      [prod.id, frame],
    )).rows[0];
    await fixture.query(`INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,actor_id)
      VALUES($1,$2,'OPENING',1,7000000,'BROWSER_POS_FIXTURE',$1,$3,(SELECT id FROM users WHERE username='demo_warehouse'))`,
      [prod.id, unit.id, `browser-pos-opening:${randomUUID()}`]);
    await fixture.query('COMMIT');
    } catch (e) { await fixture.query('ROLLBACK'); throw e; } finally { fixture.release(); }

    // 1. SALES_STAFF creates POS draft with manual excess discount & submits UC56 request
    await login(page, 'sales');
    await page.goto('/management/pos');
    await expect(page.getByRole('heading', { name: 'Bán hàng tại quầy (POS)', exact: true })).toBeVisible();

    await page.getByLabel('Chọn sản phẩm').selectOption(prod.id);
    await page.getByRole('button', { name: 'Thêm dòng', exact: true }).click();
    await page.getByLabel('Giảm giá đề xuất thêm (đ)').fill('500000');
    await page.getByRole('button', { name: 'Lưu đơn nháp', exact: true }).click();
    await expect(page.getByText(/Đã lưu đơn nháp #/)).toBeVisible();

    const headingText = await page.locator('.pos-card h2').first().innerText();
    const draftId = headingText.match(/#(\d+)/)?.[1];
    expect(draftId).toBeTruthy();

    await page.getByLabel('Lý do trình Owner duyệt giảm giá').fill('Khach hang mua xe va phu kien tai quay');
    await page.getByRole('button', { name: 'Trình Chủ cửa hàng duyệt ngoại lệ', exact: true }).click();
    await expect(page.getByText(/Đã gửi yêu cầu duyệt giảm giá #/)).toBeVisible();
    const statusText = await page.getByText(/Đã gửi yêu cầu duyệt giảm giá #/).innerText();
    const excId = statusText.match(/#(\d+)/)?.[1];
    expect(excId).toBeTruthy();

    // 2. OWNER logs in and approves UC56 request via keyboard + 5 widths
    await login(page, 'owner');
    await page.goto(`/management/discount-exceptions/${excId}`);
    await expect(page.getByRole('heading', { name: `Ngoại lệ giảm giá #${excId}` })).toBeVisible();
    await captureWidths(page, 'uc56-exc');

    const reasonInput = page.getByLabel('Lý do quyết định');
    await reasonInput.focus();
    await page.keyboard.type('Owner da kiem tra gia von va dong y giam gia');
    await page.getByLabel(/Tôi xác nhận đã kiểm tra báo giá/).check();
    await page.getByRole('button', { name: 'Duyệt ngoại lệ', exact: true }).click();
    await expect(page.getByText(new RegExp(`Đã duyệt ngoại lệ giảm giá #${excId}`))).toBeVisible();

    // 3. SALES_STAFF logs back in, opens persisted draft, assigns frame, pays cash + issues invoice at 5 widths
    await login(page, 'sales');
    await page.goto('/management/pos');
    await page.getByRole('button', { name: `Mở nháp #${draftId}`, exact: true }).click();
    await expect(page.getByText(/Duyệt bởi demo_owner/)).toBeVisible();
    await captureWidths(page, 'uc21-pos');

    await page.getByLabel(new RegExp(`Số khung xe · ${sku}`)).selectOption({ label: frame });
    await page.getByLabel('Hình thức thanh toán').selectOption('BANK_TRANSFER');
    const bankInstructions=page.getByRole('region',{name:'Hướng dẫn chuyển khoản'});
    await expect(bankInstructions.getByText(`ECO POS ${draftId}`,{exact:true})).toBeVisible();
    await expect(bankInstructions.getByText('9.500.000 ₫',{exact:true})).toBeVisible();
    await expect(bankInstructions.getByRole('img')).toBeVisible();
    await expect(bankInstructions.getByRole('link',{name:'Tải ảnh QR'})).toHaveAttribute('download','ecobike-bidv-qr-co-dinh.png');
    await bankInstructions.screenshot({ path: '../test-results/stage5/pos-qr-block.png' });
    await captureWidths(page,'pos-bank-transfer');
    await page.getByLabel('Hình thức thanh toán').selectOption('CASH');
    await expect(bankInstructions).toHaveCount(0);
    await page.getByLabel(/Đã thu đủ/).check();
    await page.getByLabel(/Phát hành luôn chứng từ nội bộ/).check();
    await page.getByRole('button', { name: 'Chốt bán hàng & xuất kho', exact: true }).click();

    await expect(page.getByText(/Biên nhận bán hàng · POS/)).toBeVisible();
    await expect(page.locator('.pos-success-box').getByRole('link', { name: /Xem chứng từ INV/ })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    try {
      if (originalPolicy) await configurePolicy(originalPolicy.maxAmount, originalPolicy.maxPercent, 'Browser acceptance restores original excess-discount policy');
    } finally { await policyApi.dispose();await db.end(); }
  }
});

test('UC21 and UC56 reject unauthorized roles cleanly', async ({ page }) => {
  await login(page, 'warehouse');
  expect((await page.request.get('/api/pos/drafts')).status()).toBe(403);
  expect((await page.request.get('/api/discount-exceptions')).status()).toBe(403);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/management/pos');
  await expect(page.getByRole('alert').getByRole('heading', { name: 'Không có quyền truy cập trang này', exact: true })).toBeVisible();
  await auditAccessibility(page, 1280);
});
