import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

test('UC22 sales issues original and linked adjustment without changing the original', async ({ page, request }) => {
  const dbName = process.env.DB_NAME ?? '';
  const dbHost = process.env.DB_HOST ?? '';
  if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(dbName) ||
    !['127.0.0.1', 'localhost'].includes(dbHost) || !process.env.DB_PASSWORD) {
    throw new Error('Invoice browser test requires isolated local DB');
  }
  const health = await (await request.get('/api/health/database')).json() as {
    database: { database: string };
  };
  expect(health.database.database).toBe(dbName);
  const pool = new Pool({ host: dbHost, port: Number(process.env.DB_PORT ?? 5432),
    database: dbName, user: process.env.DB_USER ?? 'postgres', password: process.env.DB_PASSWORD });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const product = await pool.query<{ id: string }>(`SELECT id FROM products
      WHERE status='ACTIVE' ORDER BY id LIMIT 1`);
    const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const order = await pool.query<{ id: string }>(`INSERT INTO orders(code,channel,
      status,payment_status,receiver_name,receiver_phone,subtotal,total_amount,
      placed_at,fulfillment_method) VALUES ($1,'ONLINE','COMPLETED','PAID',
      'Browser Invoice Buyer','0900000001',300000,300000,now(),'PICKUP') RETURNING id`, [code]);
    const item = await pool.query<{ id: string }>(`INSERT INTO order_items(order_id,
      product_id,quantity,unit_price,sku_snapshot,name_snapshot,tax_amount)
      VALUES ($1,$2,1,300000,'BROWSER-INVOICE','Invoice browser item',0) RETURNING id`,
    [order.rows[0].id, product.rows[0].id]);
    await pool.query(`INSERT INTO payments(order_id,method,amount,status,
      idempotency_key,paid_at) VALUES ($1,'BANK_TRANSFER',300000,'SUCCESS',$2,now())`,
    [order.rows[0].id, `browser:${randomUUID()}`]);
    expect((await page.request.post('/api/auth/login', { data: {
      identifier: 'demo_sales', password: 'Demo@1234',
    } })).ok()).toBeTruthy();
    await page.goto('/management/invoices/new');
    await page.getByLabel('ID đơn hàng').fill(order.rows[0].id);
    await page.getByRole('button', { name: 'Phát hành chứng từ' }).click();
    await expect(page.getByRole('heading', { name: /^INV\d+$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'In chứng từ' })).toBeVisible();
    await expect(page.getByText('BROWSER-INVOICE')).toBeVisible();
    const original = await pool.query<{ id: string; total_amount: string }>(`
      SELECT id,total_amount FROM invoices WHERE order_id=$1
        AND invoice_type='ORIGINAL' AND status='ISSUED'`, [order.rows[0].id]);
    expect(original.rowCount).toBe(1);
    for (const width of [390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: `test-results/invoices-${width}.png`, fullPage: true });
      }
    }
    const returned = await pool.query<{ id: string }>(`INSERT INTO return_requests
      (code,order_id,order_item_id,request_type,requested_qty,approved_qty,
      status,qc_status,net_return_amount,tax_return_amount)
      VALUES ($1,$2,$3,'RETURN',1,1,'COMPLETED','PASSED',100000,0)
      RETURNING id`, [`RET${randomUUID().replaceAll('-', '').slice(0, 12)}`,
      order.rows[0].id, item.rows[0].id]);
    await page.goto('/management/invoices/new');
    await page.getByLabel('ID đơn hàng').fill(order.rows[0].id);
    await page.getByLabel('Loại chứng từ').selectOption('ADJUSTMENT');
    await page.getByLabel('ID yêu cầu đổi trả').fill(returned.rows[0].id);
    await page.getByRole('button', { name: 'Phát hành chứng từ' }).click();
    await expect(page.getByText(`Chứng từ gốc:`, { exact: false })).toBeVisible();
    const after = await pool.query<{ invoice_type: string; total_amount: string;
      parent_invoice_id: string | null }>(`SELECT invoice_type,total_amount,parent_invoice_id
      FROM invoices WHERE order_id=$1 AND status='ISSUED' ORDER BY id`, [order.rows[0].id]);
    expect(after.rows).toEqual([
      { invoice_type: 'ORIGINAL', total_amount: original.rows[0].total_amount,
        parent_invoice_id: null },
      { invoice_type: 'ADJUSTMENT', total_amount: '-100000.00',
        parent_invoice_id: original.rows[0].id },
    ]);
    expect(errors).toEqual([]);
    expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_accountant',password:'Demo@1234'}})).ok()).toBeTruthy();
    await page.goto('/management/accounting/invoices');
    await page.getByLabel('Mã chứng từ hoặc đơn hàng').fill(code);
    await page.getByRole('button',{name:'Tìm kiếm',exact:true}).click();
    await expect(page.getByRole('heading',{name:'2 chứng từ',exact:true})).toBeVisible();
    for(const width of [390,768,1024,1440,1920]) {
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if(width===390 || width===1440) await page.screenshot({path:`test-results/accounting-invoices-${width}.png`,fullPage:true});
    }
    const adjusted=page.getByRole('row').filter({hasText:'Điều chỉnh'});
    await adjusted.getByRole('link').first().click();
    await expect(page.getByRole('button',{name:'In chứng từ'})).toBeVisible();
    await page.getByRole('link',{name:`#${original.rows[0].id}`,exact:true}).click();
    await expect(page.getByText('BROWSER-INVOICE')).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await pool.end(); }
});
