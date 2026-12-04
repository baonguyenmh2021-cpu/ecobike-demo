const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Invoice tests require isolated local database');
}
process.env.OTP_SECRET = 'test-only-invoice-secret-of-at-least-32-characters';

test('UC22 issues one immutable original and one linked return adjustment', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,
      process.env.DB_NAME);
    const product = (await db.query(`SELECT id FROM products WHERE status='ACTIVE'
      ORDER BY id LIMIT 1`)).rows[0];
    const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_phone,subtotal,total_amount,placed_at,fulfillment_method)
      VALUES ($1,'ONLINE','COMPLETED','PAID','Invoice Buyer','0900000001',
      300,300,now(),'PICKUP') RETURNING id`,
    [`ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`]);
    const orderId = order.rows[0].id;
    const item = await db.query(`INSERT INTO order_items(order_id,product_id,
      quantity,unit_price,sku_snapshot,name_snapshot,tax_amount)
      VALUES ($1,$2,1,300,'INVOICE-TEST','Invoice item',0) RETURNING id`,
    [orderId, product.id]);
    await db.query(`INSERT INTO payments(order_id,method,amount,status,
      idempotency_key,paid_at) VALUES ($1,'BANK_TRANSFER',300,'SUCCESS',$2,now())`,
    [orderId, `invoice-test:${randomUUID()}`]);
    const target = `${base}/staff/invoices`;
    assert.equal((await fetch(`${target}/1`)).status, 401);
    async function login(identifier) {
      const response = await fetch(`${base}/auth/login`, { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password: 'Demo@1234' }) });
      assert.equal(response.status, 200);
      return (response.headers.get('set-cookie') ?? '').split(';')[0];
    }
    assert.equal((await fetch(`${target}/1`, { headers: {
      cookie: await login('demo_user') } })).status, 403);
    const cookie = await login('demo_sales');
    const session = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
    assert.ok(session.permissions.includes('UC22'));
    const post = (key, body, csrf = session.csrfToken) => fetch(target, {
      method: 'POST', headers: { cookie, 'content-type': 'application/json',
        'x-csrf-token': csrf, 'idempotency-key': key }, body: JSON.stringify(body),
    });
    const originalBody = { orderId, invoiceType: 'ORIGINAL' };
    const key = randomUUID();
    assert.equal((await post(key, originalBody, 'wrong')).status, 403);
    await db.query(`UPDATE orders SET status='PICKED' WHERE id=$1`, [orderId]);
    assert.equal((await post(randomUUID(), originalBody)).status, 409);
    await db.query(`UPDATE orders SET status='COMPLETED',payment_status='UNPAID'
      WHERE id=$1`, [orderId]);
    assert.equal((await post(randomUUID(), originalBody)).status, 409);
    await db.query(`UPDATE orders SET payment_status='PAID' WHERE id=$1`, [orderId]);
    // Simulate an imported invoice whose printed code belongs to a future ID.
    const importedOrder=(await db.query(`INSERT INTO orders(code,channel,status,payment_status,receiver_name,receiver_phone,
      subtotal,total_amount,placed_at,fulfillment_method) VALUES ($1,'ONLINE','COMPLETED','PAID','Imported buyer','0900000001',1,1,now(),'PICKUP') RETURNING id`,
    [`IMPORT${randomUUID().replaceAll('-','').slice(0,12)}`])).rows[0].id;
    let reservedId,collisionCode;
    do {
      reservedId=(await db.query("SELECT nextval(pg_get_serial_sequence('invoices','id'))::text AS id")).rows[0].id;
      collisionCode=`INV${BigInt(reservedId)+1n}`;
    } while((await db.query('SELECT 1 FROM invoices WHERE code=$1',[collisionCode])).rowCount);
    await db.query(`INSERT INTO invoices(id,code,order_id,invoice_type,total_amount,issued_at,status)
      VALUES ($1,$2,$3,'ORIGINAL',1,now(),'ISSUED')`,[reservedId,collisionCode,importedOrder]);
    const [first, retry] = await Promise.all([post(key, originalBody),
      post(key, originalBody)]);
    assert.equal(first.status, 201); assert.equal(retry.status, 201);
    const created = [await first.json(), await retry.json()];
    assert.deepEqual(created.map((result) => result.changed).sort(), [false, true]);
    const invoice = created[0].invoice;
    assert.notEqual(invoice.code,collisionCode);
    assert.equal((await db.query('SELECT code FROM invoices WHERE id=$1',[reservedId])).rows[0].code,collisionCode);
    assert.equal(invoice.invoiceType, 'ORIGINAL');
    assert.equal(Number(invoice.totalAmount), 300);
    assert.equal((await post(key, { ...originalBody,
      invoiceType: 'ADJUSTMENT', returnRequestId: '1' })).status, 409);
    assert.equal((await post(randomUUID(), originalBody)).status, 409);
    const detail = await (await fetch(`${target}/${invoice.id}`,
      { headers: { cookie } })).json();
    assert.equal(detail.snapshot.order.id, orderId);
    assert.equal(detail.snapshot.items[0].sku_snapshot, 'INVOICE-TEST');
    const returned = await db.query(`INSERT INTO return_requests(code,order_id,
      order_item_id,request_type,requested_qty,approved_qty,status,qc_status,
      net_return_amount,tax_return_amount) VALUES ($1,$2,$3,'RETURN',1,1,
      'COMPLETED','PASSED',100,0) RETURNING id`,
    [`RET${randomUUID().replaceAll('-', '').slice(0, 12)}`,
      orderId, item.rows[0].id]);
    const adjustBody = { orderId, invoiceType: 'ADJUSTMENT',
      returnRequestId: returned.rows[0].id };
    await db.query(`UPDATE return_requests SET approved_qty=NULL WHERE id=$1`,
      [returned.rows[0].id]);
    assert.equal((await post(randomUUID(), adjustBody)).status, 409);
    await db.query(`UPDATE return_requests SET approved_qty=1 WHERE id=$1`,
      [returned.rows[0].id]);
    const adjustment = await post(randomUUID(), adjustBody);
    assert.equal(adjustment.status, 201);
    const adjusted = (await adjustment.json()).invoice;
    assert.equal(adjusted.parentInvoiceId, invoice.id);
    assert.equal(Number(adjusted.totalAmount), -100);
    assert.equal((await post(randomUUID(), adjustBody)).status, 409);
    const originalAgain = await (await fetch(`${target}/${invoice.id}`,
      { headers: { cookie } })).json();
    assert.equal(Number(originalAgain.totalAmount), 300);
    assert.equal((await db.query(`SELECT count(*)::int AS count FROM invoices
      WHERE order_id=$1 AND status='ISSUED'`, [orderId])).rows[0].count, 2);
  } finally { await app.close(); }
});
