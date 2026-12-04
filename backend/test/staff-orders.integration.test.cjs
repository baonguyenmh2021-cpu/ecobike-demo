const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { OrdersService } = require('../dist/modules/orders/orders.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Staff order tests require local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-staff-orders-secret-of-32-characters';

test('UC20 confirms one valid online hold without reserving twice', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const created = [];
  try {
    const product = (await db.query(`SELECT product_id FROM inventories WHERE
      quantity_on_hand-reserved_quantity-quarantine_quantity>=2
      ORDER BY quantity_on_hand-reserved_quantity-quarantine_quantity DESC
      LIMIT 1`)).rows[0].product_id;
    const reservedBefore = Number((await db.query(`SELECT reserved_quantity
      FROM inventories WHERE product_id=$1`, [product])).rows[0].reserved_quantity);
    const fixture = async ({ expired = false, address = true, cod = true } = {}) => {
      const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
        receiver_name,receiver_phone,shipping_address,subtotal,total_amount,placed_at,
        fulfillment_method,hold_expires_at)
        VALUES ($1,'ONLINE','PLACED','UNPAID','Online Buyer','0900000001',$2,
          100,100,now(),'DELIVERY',now()+$3::interval) RETURNING id`,
      [code, address ? 'Valid street address' : null, expired ? '-1 minute' : '30 minutes']);
      const id = order.rows[0].id; created.push(id);
      const item = await db.query(`INSERT INTO order_items(order_id,product_id,
        quantity,unit_price,sku_snapshot,name_snapshot)
        VALUES ($1,$2,1,100,'TEST','Test product') RETURNING id`, [id, product]);
      await db.query(`INSERT INTO inventory_reservations(order_item_id,quantity,status,
        expires_at,operation_key,created_at)
        VALUES ($1,1,'HELD',now()+$2::interval,$3,now()+$4::interval)`,
      [item.rows[0].id, expired ? '-1 minute' : '30 minutes', `hold:${code}`,
        expired ? '-2 hours' : '0 minutes']);
      const increased = await db.query(`UPDATE inventories SET reserved_quantity=
        reserved_quantity+1 WHERE product_id=$1 AND quantity_on_hand-
        reserved_quantity-quarantine_quantity>=1`, [product]);
      assert.equal(increased.rowCount, 1);
      if (cod) await db.query(`INSERT INTO audit_logs(action,entity,entity_id,after_json)
        VALUES ('CHECKOUT_PLACED','orders',$1,$2::json)`,
      [id, JSON.stringify({ paymentPreference: 'COD' })]);
      return { id, code };
    };
    const login = async (identifier) => {
      const response = await fetch(`${base}/auth/login`, { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password: 'Demo@1234' }) });
      assert.equal(response.status, 200);
      return (response.headers.get('set-cookie') ?? '').split(';')[0];
    };
    const valid = await fixture();
    const url = `${base}/staff/orders/${valid.id}`;
    assert.equal((await fetch(url)).status, 401);
    const customerCookie = await login('demo_user');
    assert.equal((await fetch(url, { headers: { cookie: customerCookie } })).status, 403);
    const cookie = await login('demo_sales');
    const session = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
    assert.ok(session.permissions.includes('UC20'));
    const confirm = (id, csrf = session.csrfToken) => fetch(`${base}/staff/orders/${id}/confirm`,
      { method: 'PATCH', headers: { cookie, 'x-csrf-token': csrf } });
    const listing = await (await fetch(`${base}/staff/orders?status=PLACED`,
      { headers: { cookie } })).json();
    assert.ok(listing.orders.some((order) => order.id === valid.id));
    assert.equal((await confirm(valid.id, 'bad')).status, 403);
    const [confirmed, concurrent] = await Promise.all([confirm(valid.id), confirm(valid.id)]);
    assert.equal(confirmed.status, 200);
    assert.equal(concurrent.status, 200);
    const outcomes = [await confirmed.json(), await concurrent.json()];
    assert.deepEqual(outcomes.map((value) => value.changed).sort(), [false, true]);
    assert.ok(outcomes.every((value) => value.status === 'CONFIRMED'));
    assert.equal((await (await confirm(valid.id)).json()).changed, false);
    const after = Number((await db.query(`SELECT reserved_quantity FROM inventories
      WHERE product_id=$1`, [product])).rows[0].reserved_quantity);
    assert.equal(after, reservedBefore + 1);
    await db.query(`UPDATE inventory_reservations SET created_at=now()-interval '2 hours'
      WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=$1)`, [valid.id]);
    await db.query(`UPDATE inventory_reservations SET expires_at=now()-interval '1 hour'
      WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=$1)`, [valid.id]);
    await app.get(OrdersService).releaseExpiredBatch(50, product);
    const preserved = await db.query(`SELECT r.status FROM inventory_reservations r
      JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=$1`, [valid.id]);
    assert.equal(preserved.rows[0].status, 'HELD');
    const balance = await db.query(`SELECT i.reserved_quantity,
      (SELECT COALESCE(sum(r.quantity),0)::int FROM inventory_reservations r
      JOIN order_items oi ON oi.id=r.order_item_id
      WHERE oi.product_id=i.product_id AND r.status='HELD') AS held
      FROM inventories i WHERE i.product_id=$1`, [product]);
    assert.equal(balance.rows[0].reserved_quantity, balance.rows[0].held);
    const expired = await fixture({ expired: true });
    assert.equal((await confirm(expired.id)).status, 409);
    const missingAddress = await fixture({ address: false });
    assert.equal((await confirm(missingAddress.id)).status, 409);
    const missingCod = await fixture({ cod: false });
    assert.equal((await confirm(missingCod.id)).status, 409);
  } finally {
    for (const id of created) {
      const held = await db.query(`SELECT COALESCE(sum(r.quantity),0)::int AS quantity
        FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id
        WHERE oi.order_id=$1 AND r.status='HELD'`, [id]);
      if (held.rows[0].quantity) await db.query(`UPDATE inventories SET reserved_quantity=
        reserved_quantity-$2 WHERE product_id=(SELECT product_id FROM order_items
        WHERE order_id=$1 LIMIT 1)`, [id, held.rows[0].quantity]);
      await db.query(`DELETE FROM inventory_reservations WHERE order_item_id IN
        (SELECT id FROM order_items WHERE order_id=$1)`, [id]);
      await db.query('DELETE FROM order_items WHERE order_id=$1', [id]);
      await db.query('DELETE FROM orders WHERE id=$1', [id]);
    }
    await app.close();
  }
});
