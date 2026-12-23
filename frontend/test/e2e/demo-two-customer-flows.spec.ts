import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { monitor, poolFor, seedIdentity } from './helpers/account-acceptance';
import { auditAccessibility } from './helpers/accessibility';

const { notificationText } = createRequire(import.meta.url)('../../../backend/dist/modules/auth/otp-crypto');
const folder = '../test-results/demo-two-customers';

test('guest and signed-in customers place separate unpaid orders; Sales reads both without posting money or issuing stock', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  mkdirSync(folder, { recursive: true });
  const guest = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const member = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const staff = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const pages = await Promise.all([guest.newPage(), member.newPage(), staff.newPage()]);
  const [guestPage, memberPage, staffPage] = pages;
  const watches = pages.map(monitor);
  const pool = await poolFor(guestPage);
  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const username = `buyer_${suffix}`, guestEmail = `guest_${suffix}@example.test`;
  const customerEmail = `${username}@example.test`, sku = `DEMO_${suffix}_XD001`;
  const photographs: string[] = [];
  async function shot(page: Page, name: string) {
    await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
    photographs.push(`${name}.png`);
  }
  async function responsive(page: Page, name: string) {
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await auditAccessibility(page, width);
      if (width === 390) await shot(page, `${name}-390`);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  async function login(page: Page, identifier: string, image?: string) {
    const destination = identifier === 'demo_sales' ? '/management/orders' : '/account/orders';
    await watches[pages.indexOf(page)].step(401, 'GET', /\/api\/auth\/me$/, async () => {
      await page.goto(`/login?redirect=${encodeURIComponent(destination)}`);
      await expect(page.getByLabel('Tên tài khoản hoặc email')).toBeVisible();
    });
    await page.getByLabel('Tên tài khoản hoặc email').fill(identifier);
    await expect(page.getByRole('button', { name: 'Đăng nhập', exact: true })).toBeEnabled();
    if (image) await shot(page, image); // Password and OTP are never included in guide captures.
    await page.getByLabel('Mật khẩu', { exact: true }).fill('Demo@1234');
    const response = page.waitForResponse(r => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST');
    const landingData = page.waitForResponse(r => r.request().method() === 'GET'
      && r.url().includes(identifier === 'demo_sales' ? '/api/staff/orders?' : '/api/customers/me/orders?'));
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    expect((await response).status()).toBe(200);
    expect((await landingData).ok()).toBe(true);
    await expect(page).toHaveURL(new RegExp(`${destination}$`));
    if (identifier === 'demo_sales') await expect(page.getByRole('navigation', { name: 'Quản lý', exact: true })).toBeVisible();
    else {
      await expect(page.getByRole('link', { name: /Tài khoản.*buyer_/ })).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: '0 đơn hàng' })).toBeVisible();
    }
  }
  async function openNewOrders(page: Page) {
    const initial = page.waitForResponse(r => r.url().includes('/api/staff/orders?')
      && !new URL(r.url()).searchParams.has('status'));
    await page.goto('/management/orders');
    expect((await initial).ok()).toBe(true);
    await expect(page.locator('.management-count')).toHaveText(/^\d+ đơn$/);
    const filtered = page.waitForResponse(r => r.url().includes('/api/staff/orders?')
      && new URL(r.url()).searchParams.get('status') === 'PLACED');
    await page.getByRole('combobox', { name: 'Trạng thái', exact: true }).selectOption('PLACED');
    expect((await filtered).ok()).toBe(true);
  }
  async function selectProduct(page: Page, image?: string) {
    await page.goto('/products');
    await page.getByLabel('Tên hoặc mã SKU').fill(sku);
    await page.getByRole('button', { name: 'Áp dụng bộ lọc' }).click();
    await expect(page.locator('.product-card')).toHaveCount(1);
    await expect(page.locator('.product-card h3')).toHaveText('[DEMO] Giant ATX 830 27.5 — 2026');
    await expect.poll(() => page.locator('.product-card img').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    if (image) await shot(page, image);
    await page.locator('.product-card a').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('[DEMO] Giant ATX 830 27.5 — 2026');
    await expect.poll(() => page.locator('.detail-art img').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  }
  async function checkout(page: Page, name: string, email: string, prefix: string) {
    await page.getByRole('button', { name: 'Thêm vào giỏ', exact: true }).click();
    await page.getByRole('link', { name: 'Xem giỏ hàng', exact: true }).click();
    await expect(page.locator('.cart-items img')).toBeVisible();
    await shot(page, `${prefix}-cart`);
    await page.getByRole('link', { name: 'Tiếp tục đặt hàng', exact: true }).click();
    await page.getByRole('radio', { name: 'Nhận tại cửa hàng', exact: true }).check();
    await page.getByRole('radio', { name: /Chuyển khoản/ }).check();
    await page.getByLabel('Tên người nhận').fill(name);
    await page.getByLabel('Số điện thoại', { exact: true }).fill('0900000001');
    await page.getByLabel('Email nhận mã xác minh đơn hàng').fill(email);
    await expect(page.getByRole('button', { name: 'Xác nhận đặt hàng', exact: true })).toBeEnabled();
    await shot(page, `${prefix}-checkout`);
    const response = page.waitForResponse(r => r.url().endsWith('/api/orders') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Xác nhận đặt hàng', exact: true }).click();
    const placed = await response; expect(placed.ok()).toBe(true);
    const order = await placed.json() as { id: string; code: string; total: string };
    expect(Number(order.total)).toBe(14450000);
    await expect(page.getByRole('heading', { name: `Đã đặt đơn ${order.code}`, exact: true })).toBeVisible();
    const qr = page.getByRole('region', { name: 'Hướng dẫn chuyển khoản' });
    await expect(qr.getByText(`ECO ${order.code}`, { exact: true })).toBeVisible();
    await expect.poll(() => qr.getByRole('img').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth === 701)).toBe(true);
    await shot(page, `${prefix}-qr`);
    return order;
  }
  try {
    const customerUserId = await seedIdentity(pool, username);
    const productData = JSON.parse(readFileSync('../scripts/data/catalogue-12-demo.json', 'utf8')).products
      .find((p: { sku: string }) => p.sku === 'XD001');
    const c = await pool.connect(); let productId = '';
    try {
      expect((await c.query('SELECT current_database() AS name')).rows[0].name).toBe(process.env.DB_NAME);
      await c.query('BEGIN');
      const brand = (await c.query('SELECT id FROM brands WHERE name=$1 ORDER BY id LIMIT 1', [productData.brand])).rows[0];
      expect(brand).toBeTruthy();
      productId = (await c.query(`INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
        list_price,cost_price_reference,warranty_months,battery_warranty_months,warranty_policy_version,status,description,color)
        SELECT $1,$2,'VEHICLE',category_id,$7,vehicle_type_id,$3,$4,warranty_months,battery_warranty_months,
        warranty_policy_version,'ACTIVE',$5,$6 FROM products WHERE product_kind='VEHICLE' AND vehicle_type_id IS NOT NULL
        ORDER BY id LIMIT 1 RETURNING id::text`,
      [sku, productData.name, productData.listPrice, productData.unitCost, productData.description, productData.color, brand.id])).rows[0].id;
      const s = productData.bicycleSpecs;
      await c.query(`INSERT INTO bicycle_specs(product_id,frame_material,gear_count,brake_type,frame_size,wheel_size_in)
        VALUES($1,$2,$3,$4,$5,$6)`, [productId, s.frameMaterial, s.gearCount, s.brakeType, s.frameSize, s.wheelSizeIn]);
      for (const [i, image] of productData.media.images.entries()) await c.query(`INSERT INTO product_images
        (product_id,image_url,storage_key,alt_text,is_primary,sort_order) VALUES($1,$2,$3,$4,$5,$6)`,
      [productId, image.path, `demo-walkthrough:${suffix}:${image.sha256}`, image.alt, image.isPrimary, i + 1]);
      await c.query(`INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost)
        VALUES($1,3,0,0,$2)`, [productId, productData.unitCost]);
      for (let n = 1; n <= 3; n++) {
        const unit = (await c.query(`INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost)
          VALUES($1,$2,'AVAILABLE',$3) RETURNING id::text`, [productId, `DEMO-${suffix}-${n}`, productData.unitCost])).rows[0];
        await c.query(`INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
          source_type,source_id,operation_key,actor_id) VALUES($1,$2,'OPENING',1,$3,'BROWSER_DEMO_FIXTURE',$1,$4,NULL)`,
        [productId, unit.id, productData.unitCost, `demo-two:${suffix}:${n}`]);
      }
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }

    // A. Guest browser places a real order through the UI, then verifies only that order's email challenge.
    await selectProduct(guestPage, '01-guest-catalogue');
    await shot(guestPage, '02-guest-product');
    const a = await checkout(guestPage, 'Khách vãng lai demo', guestEmail, '03-guest');
    await guestPage.getByRole('link', { name: 'Xác minh email và theo dõi đơn' }).click();
    await guestPage.getByLabel('Email gắn với đơn (khách mua nhanh)').fill(guestEmail);
    await watches[0].step(403, 'GET', new RegExp(`/api/orders/${a.code}/tracking$`), async () => {
      await guestPage.getByRole('button', { name: 'Tra cứu', exact: true }).click();
      await expect(guestPage.getByRole('heading', { name: 'Xác minh email cho đơn này' })).toBeVisible();
    });
    await shot(guestPage, '04-guest-email-challenge');
    const notice = (await pool.query(`SELECT body FROM notifications WHERE recipient=$1
      AND event_key LIKE 'order-tracking:%' ORDER BY id DESC LIMIT 1`, [guestEmail])).rows[0];
    expect(notice).toBeTruthy();
    const otp = notificationText(notice.body).match(/\b\d{6}\b/)?.[0];
    expect(otp).toMatch(/^\d{6}$/);
    await guestPage.getByLabel('Mã xác minh 6 chữ số').fill(otp!);
    await guestPage.getByRole('button', { name: 'Xác minh và xem đơn', exact: true }).click();
    await expect(guestPage.getByRole('heading', { name: 'Thông tin đơn hàng', exact: true })).toBeVisible();
    await expect(guestPage.getByRole('region', { name: 'Hướng dẫn chuyển khoản' }).getByText(`ECO ${a.code}`, { exact: true })).toBeVisible();
    await shot(guestPage, '05-guest-verified-order');
    await responsive(guestPage, '05-guest-verified-order');

    // B. Distinct customer context starts with a separate cart, logs in through the real form and checks history.
    await login(memberPage, username, '06-customer-login');
    const cartBefore = await memberPage.request.get('/api/carts');
    expect(cartBefore.ok()).toBe(true);
    expect((await cartBefore.json()).items).toHaveLength(0);
    await selectProduct(memberPage);
    const b = await checkout(memberPage, 'Khách thành viên demo', customerEmail, '07-member');
    expect(b.code).not.toBe(a.code);
    await memberPage.goto('/account/orders');
    await expect(memberPage.locator('.history-order').filter({ hasText: b.code })).toBeVisible();
    await expect(memberPage.locator('.history-order')).toHaveCount(1);
    await expect(memberPage.locator('.history-order').filter({ hasText: a.code })).toHaveCount(0);
    await shot(memberPage, '08-member-history');
    await memberPage.locator('.history-order').getByRole('link', { name: 'Xem chi tiết', exact: true }).click();
    await expect(memberPage.getByRole('heading', { name: 'Thông tin đơn hàng', exact: true })).toBeVisible();
    await shot(memberPage, '09-member-order');
    await responsive(memberPage, '09-member-order');
    await memberPage.reload();
    await expect(memberPage.getByRole('region', { name: 'Hướng dẫn chuyển khoản' }).getByText(`ECO ${b.code}`, { exact: true })).toBeVisible();
    expect((await memberPage.request.get(`/api/orders/${a.code}/tracking`)).status()).toBe(403);
    expect((await guestPage.request.get(`/api/orders/${b.code}/tracking`)).status()).toBe(403);

    // C. A third Sales context reads both newly placed orders and does not confirm unpaid bank transfers.
    await login(staffPage, 'demo_sales');
    await openNewOrders(staffPage);
    for (const order of [a, b]) await expect(staffPage.getByRole('row').filter({ hasText: order.code })).toBeVisible();
    await shot(staffPage, '10-sales-both-orders');
    await responsive(staffPage, '10-sales-both-orders');
    for (const [i, order] of [a, b].entries()) {
      await openNewOrders(staffPage);
      await staffPage.getByRole('row').filter({ hasText: order.code }).getByRole('link', { name: 'Xử lý', exact: true }).click();
      await expect(staffPage.getByRole('heading', { level: 1 })).toHaveText(order.code);
      await expect(staffPage.getByText('Đơn chọn chuyển khoản cần đối soát đủ tiền trước khi xác nhận.', { exact: true })).toBeVisible();
      await shot(staffPage, i ? '12-sales-member-order' : '11-sales-guest-order');
    }
    const state = (await pool.query(`SELECT id::text,code,customer_id::text,status,payment_status,total_amount::text,
      (SELECT count(*)::int FROM payments p WHERE p.order_id=o.id) payments,
      (SELECT count(*)::int FROM audit_logs a WHERE a.entity='orders' AND a.entity_id=o.id AND a.action='ORDER_CONFIRMED') confirmations
      FROM orders o WHERE o.id=ANY($1::bigint[]) ORDER BY o.id`, [[a.id, b.id]])).rows;
    expect(state).toHaveLength(2);
    for (const order of state) expect(order).toMatchObject({ status: 'PLACED', payment_status: 'UNPAID', payments: 0, confirmations: 0 });
    expect(state[0].customer_id).toBeNull();
    const customer = (await pool.query('SELECT id::text FROM customers WHERE user_id=$1', [customerUserId])).rows[0];
    expect(state[1].customer_id).toBe(customer.id);
    const inventory = (await pool.query(`SELECT quantity_on_hand,reserved_quantity,quarantine_quantity,
      (SELECT count(*)::int FROM stock_movements m WHERE m.product_id=i.product_id AND m.movement_type<>'OPENING') nonOpeningMovements
      FROM inventories i WHERE product_id=$1`, [productId])).rows[0];
    expect(inventory).toMatchObject({ quantity_on_hand: 3, reserved_quantity: 2, quarantine_quantity: 0, nonopeningmovements: 0 });
    expect((await pool.query(`SELECT count(*)::int n FROM inventory_reservations r
      JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=ANY($1::bigint[])
      AND r.status='HELD' AND r.quantity=1`, [[a.id,b.id]])).rows[0].n).toBe(2);
    expect((await pool.query(`SELECT count(*)::int n FROM vehicle_units WHERE product_id=$1
      AND status='AVAILABLE'`, [productId])).rows[0].n).toBe(3);
    for (const watch of watches) expect(watch.errors).toEqual([]);
    writeFileSync(`${folder}/run.json`, JSON.stringify({ capturedAtUtc: new Date().toISOString(),
      database: process.env.DB_NAME, browserContexts: 3, sku, customerUsername: username,
      guestOrder: a.code, memberOrder: b.code, total: a.total, states: state.map(({ customer_id, ...row }) => row),
      inventory, photographs, screenshotOtpOrPassword: false, emailDelivery: 'local encrypted outbox only; no external email sent',
      realBankTransfer: false, finalStatus: 'PLACED / UNPAID', expectedHttp: 'two UI401 initial session checks; one UI403 before guest verification; two API403 ownership assertions',
      unexpectedErrors: watches.flatMap(w => w.errors), responsiveWidths: [390,768,1024,1440,1920] }, null, 2));
  } finally {
    await Promise.all([guest.close(), member.close(), staff.close()]);
    await pool.end();
  }
});
