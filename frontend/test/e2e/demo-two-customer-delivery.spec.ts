import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { monitor, poolFor, seedIdentity } from './helpers/account-acceptance';
import { auditAccessibility } from './helpers/accessibility';

const { notificationText } = createRequire(import.meta.url)('../../../backend/dist/modules/auth/otp-crypto');
const folder = '../test-results/demo-delivery-fresh';

test('guest and account delivery demo: UI ordering, test settlement, confirmation, distinct vehicle issue, manual delivery and private customer results', async ({ browser, baseURL }) => {
  test.setTimeout(600_000); // Five isolated UI roles, screenshots and full-page multi-viewport audits.
  mkdirSync(folder, { recursive: true });
  const guest = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const member = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const staff = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const accountant = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const warehouse = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const pages = await Promise.all([guest.newPage(), member.newPage(), staff.newPage(), accountant.newPage(), warehouse.newPage()]);
  const [guestPage, memberPage, staffPage, accountantPage, warehousePage] = pages;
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
    const destinations: Record<string, [string,string]> = {demo_sales: ['/management/orders','/api/staff/orders?'], demo_accountant: ['/management/payments','/api/staff/payments?'], demo_warehouse: ['/management/inventory/reservations','/api/inventory/reservations?']};
    const [destination, landingApi] = destinations[identifier] ?? ['/account/orders','/api/customers/me/orders?'];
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
      && r.url().includes(landingApi));
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    expect((await response).status()).toBe(200);
    expect((await landingData).ok()).toBe(true);
    await expect(page).toHaveURL(new RegExp(`${destination}$`));
    if (identifier.startsWith('demo_')) await expect(page.getByRole('navigation', { name: 'Quản lý', exact: true })).toBeVisible();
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
    await page.getByRole('radio', { name: 'Giao hàng', exact: true }).check();
    await page.getByRole('radio', { name: /Chuyển khoản/ }).check();
    await page.getByLabel('Địa chỉ giao hàng').fill('Địa chỉ mô phỏng giao hàng — database test cô lập');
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
    let carrierId = '';
    const issuedFrames: string[] = [];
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
        AND EXISTS(SELECT 1 FROM warranty_policies wp WHERE wp.version_code=products.warranty_policy_version)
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
      carrierId=(await c.query("INSERT INTO carriers(name,status) VALUES($1,'ACTIVE') RETURNING id::text",[`[TEST] Giao vận mô phỏng ${suffix}`])).rows[0].id;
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

    // C. Staff roles continue the same two DELIVERY orders through real UI below.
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
    const orders = [a,b];
    expect((await pool.query('SELECT fulfillment_method FROM orders WHERE id=ANY($1::bigint[])', [[a.id,b.id]])).rows)
      .toEqual([{fulfillment_method:'DELIVERY'},{fulfillment_method:'DELIVERY'}]);
    await login(staffPage, 'demo_sales');
    await openNewOrders(staffPage);
    for (const order of orders) await expect(staffPage.getByRole('row').filter({hasText:order.code})).toBeVisible();
    await shot(staffPage,'10-sales-both-new-orders');
    const salesSession=await (await staffPage.request.get('/api/auth/me')).json();
    for (const order of orders) {
      const denied=await staffPage.request.patch(`/api/staff/orders/${order.id}/confirm`,{headers:{'X-CSRF-Token':salesSession.csrfToken},data:{}});
      expect(denied.status()).toBe(409);
    }
    expect((await pool.query("SELECT count(*)::int n FROM orders WHERE id=ANY($1::bigint[]) AND status='PLACED' AND payment_status='UNPAID'",[[a.id,b.id]])).rows[0].n).toBe(2);

    // Test-only simulated settlement via the actual Accountant UI, not a real bank receipt.
    await login(accountantPage,'demo_accountant');
    await shot(accountantPage,'11-accountant-both-pending');
    const bankReferences:string[]=[];
    for (const [i,order] of orders.entries()) {
      if(i)await accountantPage.goto('/management/payments');
      const row=accountantPage.getByRole('row').filter({has:accountantPage.locator(`a[href="/management/payments/${order.id}"]`)});
      await expect(row).toBeVisible();
      await row.getByRole('link',{name:'Đối chiếu',exact:true}).click();
      await expect(accountantPage.getByRole('heading',{name:'Xác nhận chuyển khoản',exact:true})).toBeVisible();
      const reference=`TEST-${suffix}-${i?'B':'A'}`.toUpperCase();
      bankReferences.push(reference);
      await accountantPage.getByLabel('Số tiền thực nhận (VND)').fill('14450000');
      await accountantPage.getByLabel('Mã giao dịch ngân hàng').fill(reference);
      await accountantPage.getByLabel('Căn cứ đối chiếu').fill(`MÔ PHỎNG TEST CÔ LẬP: đối chiếu ${order.code}, không có chuyển tiền ngân hàng thật.`);
      await shot(accountantPage,i?'14-accountant-B-form':'12-accountant-A-form');
      const posted=accountantPage.waitForResponse(r=>r.url().endsWith(`/api/staff/payments/${order.id}/bank-transfer`)&&r.request().method()==='POST');
      await accountantPage.getByRole('button',{name:'Xác nhận đã thu',exact:true}).click();
      expect((await posted).status()).toBe(201);
      await expect(accountantPage.getByRole('status')).toHaveText('Đã ghi nhận khoản chuyển và bút toán sổ tiền.');
      await expect(accountantPage.getByText(reference,{exact:false})).toBeVisible();
      await shot(accountantPage,i?'15-accountant-B-recorded':'13-accountant-A-recorded');
    }
    await responsive(accountantPage,'15-accountant-B-recorded');
    const paidRows=(await pool.query(`SELECT o.id::text,o.payment_status,p.amount::text,p.gateway_txn_id AS bank_reference,
      c.status AS cash_status,c.txn_type,c.amount::text AS cash_amount FROM orders o JOIN payments p ON p.order_id=o.id
      JOIN cash_transactions c ON c.source_type='PAYMENT' AND c.source_id=p.id
      WHERE o.id=ANY($1::bigint[]) ORDER BY o.id`,[[a.id,b.id]])).rows;
    expect(paidRows).toHaveLength(2);
    paidRows.forEach((row,i)=>expect(row).toMatchObject({id:orders[i].id,payment_status:'PAID',amount:'14450000.00',
      bank_reference:bankReferences[i],cash_status:'POSTED',txn_type:'IN',cash_amount:'14450000.00'}));

    // Sales confirms only the same now-paid orders.
    for (const [i,order] of orders.entries()) {
      await openNewOrders(staffPage);
      await staffPage.getByRole('row').filter({hasText:order.code}).getByRole('link',{name:'Xử lý',exact:true}).click();
      await expect(staffPage.getByRole('heading',{level:1})).toHaveText(order.code);
      await expect(staffPage.getByText(/Thanh toán: Đã thanh toán/)).toBeVisible();
      const posted=staffPage.waitForResponse(r=>r.url().endsWith(`/api/staff/orders/${order.id}/confirm`)&&r.request().method()==='PATCH');
      await staffPage.getByRole('button',{name:'Xác nhận đơn',exact:true}).click();
      expect((await posted).status()).toBe(200);
      await expect(staffPage.getByRole('status')).toContainText('Đơn đã được xác nhận');
      await shot(staffPage,i?'17-sales-B-confirmed':'16-sales-A-confirmed');
    }

    // Warehouse chooses a different concrete vehicle for each one-unit order.
    await login(warehousePage,'demo_warehouse');
    await shot(warehousePage,'18-warehouse-both-reservations');
    for (const [i,order] of orders.entries()) {
      if(i)await warehousePage.goto('/management/inventory/reservations');
      const row=warehousePage.getByRole('row').filter({hasText:order.code});
      await expect(row).toBeVisible();
      await row.getByRole('link',{name:'Xuất hàng',exact:true}).click();
      const select=warehousePage.getByLabel('Số khung xe',{exact:true});
      await expect(select.locator('option')).toHaveCount(i?3:4);
      const selectedValue=await select.locator('option').nth(1).getAttribute('value');
      await select.selectOption(selectedValue!);
      const frame=(await select.locator('option:checked').textContent())!.split(' (')[0];
      expect(issuedFrames).not.toContain(frame);issuedFrames.push(frame);
      await shot(warehousePage,i?'21-warehouse-B-frame':'19-warehouse-A-frame');
      const posted=warehousePage.waitForResponse(r=>/\/api\/inventory\/reservations\/\d+\/issue$/.test(r.url())&&r.request().method()==='POST');
      await warehousePage.getByRole('button',{name:'Xác nhận xuất kho',exact:true}).click();
      expect((await posted).status()).toBe(201);
      await expect(warehousePage.getByRole('status')).toHaveText('Đã ghi nhận xuất kho và cập nhật đơn.');
      await expect(warehousePage.getByText(`Đã xuất kho · Số khung ${frame}.`,{exact:true})).toBeVisible();
      await shot(warehousePage,i?'22-warehouse-B-issued':'20-warehouse-A-issued');
    }
    await responsive(warehousePage,'22-warehouse-B-issued');

    // Manual test shipments: every external event is explicitly simulated in its evidence URL.
    const shipments:Array<{orderCode:string;shipmentId:string;trackingCode:string}>=[];
    for (const [i,order] of orders.entries()) {
      await warehousePage.goto('/management/shipments');
      await warehousePage.getByLabel('Loại vận chuyển',{exact:true}).selectOption('OUTBOUND');
      await warehousePage.getByLabel('ID đơn nguồn',{exact:true}).fill(order.id);
      await warehousePage.getByLabel('Hãng vận chuyển',{exact:true}).selectOption(carrierId);
      const trackingCode=`TEST-${suffix}-${i?'B':'A'}`;
      await warehousePage.getByLabel('Mã vận đơn',{exact:true}).fill(trackingCode);
      await expect(warehousePage.getByRole('button',{name:'Tạo vận đơn',exact:true})).toBeEnabled();
      await shot(warehousePage,i?'27-shipment-B-form':'23-shipment-A-form');
      const created=warehousePage.waitForResponse(r=>r.url().endsWith('/api/shipments')&&r.request().method()==='POST');
      await warehousePage.getByRole('button',{name:'Tạo vận đơn',exact:true}).click();
      const createdResponse=await created;expect(createdResponse.status()).toBe(201);
      const {shipmentId}=await createdResponse.json();
      shipments.push({orderCode:order.code,shipmentId,trackingCode});
      const row=warehousePage.getByRole('row').filter({hasText:trackingCode});
      await expect(row.getByText('Chờ bàn giao',{exact:true})).toBeVisible();
      await shot(warehousePage,i?'28-shipment-B-created':'24-shipment-A-created');
      for(const status of ['HANDED_OVER','DELIVERED']) {
        await row.getByRole('button',{name:'Cập nhật',exact:true}).click();
        await warehousePage.getByLabel('Trạng thái mới',{exact:true}).selectOption(status);
        await warehousePage.getByLabel('URL bằng chứng giao nhận (HTTPS)',{exact:true})
          .fill(`https://example.test/SIMULATED-NOT-REAL/${trackingCode}/${status}`);
        if(!i&&status==='HANDED_OVER')await shot(warehousePage,'25-shipment-A-handover-form');
        const posted=warehousePage.waitForResponse(r=>r.url().endsWith(`/api/shipments/${shipmentId}`)&&r.request().method()==='PATCH');
        await warehousePage.getByRole('button',{name:'Lưu trạng thái',exact:true}).click();
        expect((await posted).status()).toBe(200);
        await expect(warehousePage.getByRole('heading',{name:`Cập nhật ${trackingCode}`,exact:true})).toHaveCount(0);
        await expect(row.getByText(status==='DELIVERED'?'Đã giao':'Đã bàn giao',{exact:true})).toBeVisible();
        if(!i&&status==='HANDED_OVER')await shot(warehousePage,'26-shipment-A-handed-over');
        if(!i&&status==='DELIVERED')await shot(warehousePage,'26b-shipment-A-delivered');
        expect((await pool.query('SELECT status,payment_status FROM orders WHERE id=$1',[order.id])).rows[0])
          .toEqual({status,payment_status:'PAID'});
      }
    }
    await shot(warehousePage,'29-shipments-both-delivered');
    await responsive(warehousePage,'29-shipments-both-delivered');

    // Both customers reload the same private views and read the matching shipment.
    for(const [i,page] of [guestPage,memberPage].entries()) {
      const order=orders[i], shipment=shipments[i];
      await page.reload();
      if(!i) {
        // Anonymous reload retains the capability but does not auto-submit the lookup form.
        await page.getByLabel('Email gắn với đơn (khách mua nhanh)').fill(guestEmail);
        await page.getByRole('button',{name:'Tra cứu',exact:true}).click();
      }
      await expect(page.getByRole('heading',{name:'Thông tin đơn hàng',exact:true})).toBeVisible();
      await expect(page.locator('.tracking-detail')).toContainText(order.code);
      await expect(page.getByText('Đã giao',{exact:true})).toBeVisible();
      await expect(page.getByText('Đã thanh toán',{exact:true})).toBeVisible();
      await expect(page.getByText(new RegExp(`Đã giao.*${shipment.trackingCode}`))).toBeVisible();
      await expect(page.getByRole('region',{name:'Hướng dẫn chuyển khoản'})).toHaveCount(0);
      await shot(page,i?'31-member-delivered':'30-guest-delivered');
      await responsive(page,i?'31-member-delivered':'30-guest-delivered');
    }
    await memberPage.goto('/account/orders');
    await expect(memberPage.locator('.history-order')).toHaveCount(1);
    await expect(memberPage.locator('.history-order')).toContainText(b.code);
    await expect(memberPage.locator('.history-order')).toContainText('Đã giao');
    await expect(memberPage.locator('.history-order').filter({hasText:a.code})).toHaveCount(0);
    await shot(memberPage,'32-member-delivered-history');
    expect((await memberPage.request.get(`/api/orders/${a.code}/tracking`)).status()).toBe(403);
    expect((await guestPage.request.get(`/api/orders/${b.code}/tracking`)).status()).toBe(403);

    const finalState=(await pool.query(`SELECT id::text,code,status,payment_status,fulfillment_method,delivered_at IS NOT NULL AS delivered,
      (SELECT count(*)::int FROM payments p WHERE p.order_id=o.id) payments,
      (SELECT count(*)::int FROM audit_logs a WHERE a.entity='orders' AND a.entity_id=o.id AND a.action='ORDER_CONFIRMED') confirmations
      FROM orders o WHERE o.id=ANY($1::bigint[]) ORDER BY o.id`,[[a.id,b.id]])).rows;
    expect(finalState).toHaveLength(2);
    for(const row of finalState)expect(row).toMatchObject({status:'DELIVERED',payment_status:'PAID',fulfillment_method:'DELIVERY',delivered:true,payments:1,confirmations:1});
    const finalInventory=(await pool.query(`SELECT quantity_on_hand,reserved_quantity,quarantine_quantity FROM inventories WHERE product_id=$1`,[productId])).rows[0];
    expect(finalInventory).toEqual({quantity_on_hand:1,reserved_quantity:0,quarantine_quantity:0});
    const movements=(await pool.query(`SELECT source_id::text,signed_qty,unit_cost::text,vehicle_unit_id::text
      FROM stock_movements WHERE product_id=$1 AND movement_type='SALE_ISSUE' ORDER BY id`,[productId])).rows;
    expect(movements).toHaveLength(2);
    movements.forEach((row,i)=>expect(row).toMatchObject({source_id:orders[i].id,signed_qty:-1,unit_cost:Number(productData.unitCost).toFixed(2)}));
    expect(new Set(movements.map(row=>row.vehicle_unit_id)).size).toBe(2);
    expect((await pool.query("SELECT count(*)::int n FROM vehicle_units WHERE product_id=$1 AND status='AVAILABLE'",[productId])).rows[0].n).toBe(1);
    expect((await pool.query(`SELECT count(*)::int n FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id
      WHERE oi.order_id=ANY($1::bigint[]) AND r.status='ISSUED'`,[[a.id,b.id]])).rows[0].n).toBe(2);
    const warranties=(await pool.query(`SELECT w.id::text,w.customer_id::text,w.policy_version,oi.order_id::text FROM warranties w
      JOIN order_items oi ON oi.id=w.order_item_id WHERE oi.order_id=ANY($1::bigint[]) ORDER BY oi.order_id`,[[a.id,b.id]])).rows;
    expect(warranties).toHaveLength(2);
    expect(warranties[0].customer_id).toBeNull();expect(warranties[1].customer_id).toBe(customer.id);
    const unchangedFinance=(await pool.query(`SELECT c.amount::text,c.status FROM cash_transactions c JOIN payments p ON p.id=c.source_id
      WHERE c.source_type='PAYMENT' AND p.order_id=ANY($1::bigint[]) ORDER BY c.id`,[[a.id,b.id]])).rows;
    expect(unchangedFinance).toEqual([{amount:'14450000.00',status:'POSTED'},{amount:'14450000.00',status:'POSTED'}]);
    writeFileSync(`${folder}/run.json`,JSON.stringify({capturedAtUtc:new Date().toISOString(),database:process.env.DB_NAME,
      browserContexts:5,sku,customerUsername:username,guestOrder:a,memberOrder:b,issuedFrames,shipments,bankReferences,
      initialStates:state.map(({customer_id,...row})=>row),finalStates:finalState,initialInventory:inventory,finalInventory,
      movements,warranties,photographs,screenshotOtpOrPassword:false,emailDelivery:'encrypted local test outbox only',
      realBankTransfer:false,realCarrierDelivery:false,externalProofs:'SIMULATED-NOT-REAL example.test URLs',
      finalStatus:'DELIVERED / PAID',functionalChecksComplete:true,
      softAssertionFailures:test.info().errors.length,
      browserQualityGate:watches.some(w=>w.errors.length)||test.info().errors.length?'FAIL':'PASS',
      unexpectedErrors:watches.flatMap(w=>w.errors),
      expectedHttp:'four initial UI401 session checks; one UI403 guest challenge; four API403 ownership; two API409 unpaid confirmation gates',
      responsiveWidths:[390,768,1024,1440,1920]},null,2));
    // Persist evidence even if QA fails; every original zero-error assertion still fails the suite.
    for (const watch of watches) expect(watch.errors).toEqual([]);
  } finally {
    await Promise.all([guest.close(), member.close(), staff.close(), accountant.close(), warehouse.close()]);
    await pool.end();
  }
});
