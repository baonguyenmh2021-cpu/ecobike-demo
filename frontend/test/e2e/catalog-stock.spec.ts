import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { monitor, poolFor, seedIdentity } from './helpers/account-acceptance';
import { auditAccessibility } from './helpers/accessibility';

test('guests and signed-in customers see the same available quantities across home/list/detail', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const folder = '../test-results/catalog-stock';
  mkdirSync(folder, { recursive: true });
  const guest = await browser.newContext({ baseURL });
  const member = await browser.newContext({ baseURL });
  const pages = await Promise.all([guest.newPage(), member.newPage()]);
  const watches = pages.map(monitor), pool = await poolFor(pages[0]);
  const prefix = `QUANTITY_${randomUUID().replaceAll('-', '').slice(0, 8)}`;
  const username = `stock_${randomUUID().replaceAll('-', '').slice(0, 8)}`;
  const records: { id: string; sku: string; label: string; quantity: number | null; status: string }[] = [];
  const screenshots: string[] = [];
  try {
    // These are isolated read-projection fixtures, not receiving/stock-ledger acceptance.
    expect((await pool.query('SELECT current_database() name')).rows[0].name).toBe(process.env.DB_NAME);
    const threshold = Number((await pool.query("SELECT setting_value FROM system_settings WHERE setting_key='PUBLIC_LOW_STOCK_THRESHOLD'")).rows[0]?.setting_value ?? 3);
    expect(threshold).toBeGreaterThanOrEqual(2);
    expect(threshold).toBeLessThan(1000);
    await seedIdentity(pool, username);
    const vehicle = (await pool.query("SELECT category_id,vehicle_type_id FROM products WHERE product_kind='VEHICLE' ORDER BY id LIMIT 1")).rows[0];
    const accessory = (await pool.query("SELECT category_id FROM products WHERE product_kind='ACCESSORY' ORDER BY id LIMIT 1")).rows[0];
    for (const f of [
      { key: 'AVAILABLE', name: 'Giant ATX 830 · còn hàng', kind: 'VEHICLE', physical: threshold + 17, reserved: 3, quarantine: 4, quantity: threshold + 10, status: 'IN_STOCK', label: `Còn ${threshold + 10} chiếc` },
      { key: 'LOW', name: 'Giant ATX 830 · sắp hết', kind: 'VEHICLE', physical: 5, reserved: 1, quarantine: 2, quantity: 2, status: 'LOW_STOCK', label: 'Sắp hết — còn 2 chiếc' },
      { key: 'EMPTY', name: 'Giant ATX 830 · hết hàng', kind: 'VEHICLE', physical: 4, reserved: 2, quarantine: 2, quantity: 0, status: 'OUT_OF_STOCK', label: 'Hết hàng · 0 chiếc' },
      { key: 'MISSING', name: 'Giant ATX 830 · đang cập nhật', kind: 'VEHICLE', physical: null, reserved: 0, quarantine: 0, quantity: null, status: 'UNKNOWN', label: 'Đang cập nhật số lượng' },
      { key: 'ACCESSORY', name: 'Phụ kiện · số lượng có thể đặt', kind: 'ACCESSORY', physical: 1234, reserved: 20, quarantine: 5, quantity: 1209, status: 'IN_STOCK', label: 'Còn 1.209 sản phẩm' },
    ]) {
      expect((await pool.query('SELECT current_database() name')).rows[0].name).toBe(process.env.DB_NAME);
      const sku = `${prefix}_${f.key}`;
      const id = String((await pool.query(`INSERT INTO products(sku,name,product_kind,category_id,vehicle_type_id,list_price,status)
        VALUES($1,$2,$3,$4,$5,14450000,'ACTIVE') RETURNING id`, [sku, f.name, f.kind, f.kind === 'VEHICLE' ? vehicle.category_id : accessory.category_id, f.kind === 'VEHICLE' ? vehicle.vehicle_type_id : null])).rows[0].id);
      if (f.physical !== null) await pool.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity) VALUES($1,$2,$3,$4)', [id, f.physical, f.reserved, f.quarantine]);
      // Real approved photo only for its actual model; accessory uses the honest missing-image state.
      if (f.kind === 'VEHICLE') await pool.query("INSERT INTO product_images(product_id,image_url,storage_key,alt_text,is_primary,sort_order) VALUES($1,'/assets/products/xd001/01-chinh.jpg',$2,'Giant ATX 830',true,1)", [id, `catalog-stock-test:${id}`]);
      records.push({ id, sku, label: f.label, quantity: f.quantity, status: f.status });
    }
    const snapshot = async () => (await pool.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY product_id', [records.map(x => x.id)])).rows;
    const before = await snapshot();
    const signedIn = pages[1];
    await watches[1].step(401, 'GET', /\/api\/auth\/me$/, async () => {
      await signedIn.goto('/login?redirect=%2Faccount%2Forders');
      await expect(signedIn.getByLabel('Tên tài khoản hoặc email')).toBeVisible();
    });
    await signedIn.getByLabel('Tên tài khoản hoặc email').fill(username);
    await signedIn.getByLabel('Mật khẩu', { exact: true }).fill('Demo@1234');
    const landing = signedIn.waitForResponse(r => r.url().includes('/api/customers/me/orders?'));
    await signedIn.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    expect((await landing).ok()).toBe(true);
    await expect(signedIn.getByRole('status').filter({ hasText: '0 đơn hàng' })).toBeVisible();

    const publicPayloads = [];
    for (const [index, page] of pages.entries()) {
      const sessionReady = async () => {
        if (index === 1) await expect(page.getByRole('link', { name: `Tài khoản · ${username}`, exact: true })).toBeVisible();
      };
      const list = await page.request.get(`/api/products?q=${prefix}`);
      expect(list.headers()['cache-control']).toBe('no-store');
      const payload = await list.json();
      expect(payload.items).toHaveLength(5);
      expect(JSON.stringify(payload)).not.toMatch(/quantity_on_hand|reserved_quantity|quarantine_quantity|average_unit_cost|storage_key|frame_number/);
      publicPayloads.push(payload);
      for (const record of records) {
        expect(payload.items.find((x: { sku: string }) => x.sku === record.sku).available_quantity).toBe(record.quantity);
        const response = await page.request.get(`/api/products/${record.sku}`);
        expect(response.headers()['cache-control']).toBe('no-store');
        const data = (await response.json()).data;
        expect(data.availableQuantity).toBe(record.quantity);
        expect(data.stockStatus).toBe(record.status);
        await page.goto(`/products/${record.sku}`);
        await expect(page.locator('.detail-copy .stock')).toHaveText(record.label);
        await sessionReady();
        if ((record.quantity ?? 0) === 0) await expect(page.getByRole('button', { name: 'Thêm vào giỏ', exact: true })).toHaveCount(0);
      }

      for (const width of [390, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const route of ['list', 'detail', 'home']) {
          await page.goto(route === 'list' ? `/products?q=${prefix}` : route === 'detail' ? `/products/${records[1].sku}` : '/');
          if (route === 'list') for (const record of records) await expect(page.locator('.product-card').filter({ hasText: record.sku }).locator('.stock')).toHaveText(record.label);
          else if (route === 'detail') await expect(page.locator('.detail-copy .stock')).toHaveText('Sắp hết — còn 2 chiếc');
          else await expect(page.locator('.home-product').filter({ hasText: records[1].sku }).locator('.stock')).toHaveText('Sắp hết — còn 2 chiếc');
          await sessionReady();
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
          expect(await page.locator('.product-copy .sku,.detail-copy .sku,.home-product-info p').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth))).toBe(true);
          await auditAccessibility(page, width);
          if ((index === 0 && route !== 'home') || (width === 1440)) {
            const path = `${folder}/${index === 0 ? 'guest' : 'member'}-${route}-${width}.png`;
            await page.screenshot({ path, fullPage: true }); screenshots.push(path);
          }
        }
      }
      // Keyboard users can reach and open the actual product link.
      await page.goto(`/products?q=${prefix}`);
      await sessionReady();
      const link = page.locator('.product-card').filter({ hasText: records[1].sku }).getByRole('link');
      await link.focus(); await expect(link).toBeFocused();
      await page.keyboard.press('Enter'); await expect(page.locator('.detail-copy .stock')).toHaveText('Sắp hết — còn 2 chiếc');
      await sessionReady();
      await page.reload(); await expect(page.locator('.detail-copy .stock')).toHaveText('Sắp hết — còn 2 chiếc');
      await sessionReady();
    }
    expect(publicPayloads[0]).toEqual(publicPayloads[1]);
    expect(await snapshot()).toEqual(before);
    for (const watch of watches) expect(watch.errors).toEqual([]);
    writeFileSync(`${folder}/evidence.json`, JSON.stringify({ database: process.env.DB_NAME, prefix, records, screenshots, states: 3, contexts: 2, widths: [390, 768, 1024, 1440, 1920], note: 'Projection fixtures only; no live/demo database mutation or stock workflow acceptance.' }, null, 2));
  } finally { await pool.end(); await guest.close(); await member.close(); }
});
