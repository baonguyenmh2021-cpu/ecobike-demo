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
  throw new Error('Cancellation tests require local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-order-cancellation-secret-of-32-characters';

test('UC14 unpaid cancellation releases hold once; paid and handed-off paths are distinct', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const created = [];
  try {
    const login = await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: 'demo_user', password: 'Demo@1234' }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const customer = (await db.query(`SELECT c.id FROM customers c JOIN users u ON
      u.id=c.user_id WHERE u.username='demo_user'`)).rows[0].id;
    const productRow = (await db.query(`SELECT i.product_id AS id,p.sku
      FROM inventories i JOIN products p ON p.id=i.product_id
      WHERE i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity>=2
      AND EXISTS (SELECT 1 FROM vehicle_units v WHERE v.product_id=i.product_id
        AND v.status='AVAILABLE' AND v.reserved_order_id IS NULL)
      ORDER BY i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity DESC
      LIMIT 1`)).rows[0];
    assert.ok(productRow, 'test fixture needs available vehicle inventory');
    const product = productRow.id;
    const initial = Number((await db.query(`SELECT reserved_quantity FROM inventories
      WHERE product_id=$1`, [product])).rows[0].reserved_quantity);
    const fixture = async (paid = false, issued = false, handoff = false,
      assignVehicle = false) => {
      const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const order = await db.query(`INSERT INTO orders(code,customer_id,channel,status,
        payment_status,receiver_name,subtotal,total_amount,placed_at,fulfillment_method)
        VALUES ($1,$2,'ONLINE','PLACED',$3,'Cancel Customer',100,100,now(),'PICKUP')
        RETURNING id`, [code, customer, paid ? 'PAID' : 'UNPAID']);
      const id = order.rows[0].id; created.push(id);
      const item = await db.query(`INSERT INTO order_items(order_id,product_id,quantity,
        unit_price,sku_snapshot,name_snapshot) VALUES ($1,$2,1,100,$3,'Test bike')
        RETURNING id`, [id, product, productRow.sku]);
      if (!issued) {
        const reserved = await db.query(`UPDATE inventories SET reserved_quantity=
          reserved_quantity+1 WHERE product_id=$1 AND quantity_on_hand-
          reserved_quantity-quarantine_quantity>=1`, [product]);
        assert.equal(reserved.rowCount, 1);
      }
      await db.query(`INSERT INTO inventory_reservations(order_item_id,quantity,status,
        expires_at,operation_key) VALUES ($1,1,$2,now()+interval '30 minutes',$3)`,
      [item.rows[0].id, issued ? 'ISSUED' : 'HELD', `hold:${code}`]);
      let vehicleId;
      if (assignVehicle) {
        vehicleId = (await db.query(`SELECT id FROM vehicle_units WHERE product_id=$1
          AND status='AVAILABLE' AND reserved_order_id IS NULL ORDER BY id LIMIT 1`,
        [product])).rows[0].id;
        await db.query(`UPDATE vehicle_units SET status='RESERVED',reserved_order_id=$2
          WHERE id=$1`, [vehicleId, id]);
        await db.query('UPDATE order_items SET vehicle_unit_id=$2 WHERE id=$1',
          [item.rows[0].id, vehicleId]);
      }
      if (paid) await db.query(`INSERT INTO payments(order_id,method,amount,status,
        idempotency_key,paid_at) VALUES ($1,'CASH',100,'SUCCESS',$2,now())`,
      [id, `payment:${code}`]);
      if (handoff) await db.query(`INSERT INTO shipments(shipment_type,order_id,status)
        VALUES ('OUTBOUND',$1,'IN_TRANSIT')`, [id]);
      const detail = await fetch(`${base}/orders/${code}/tracking`, { headers: { cookie } });
      assert.equal(detail.status, 200);
      const { cancellationToken } = await detail.json();
      const cancel = (token = cancellationToken, reason = 'Changed my mind') =>
        fetch(`${base}/orders/${code}/cancel`, { method: 'POST',
          headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': token },
          body: JSON.stringify({ reason }) });
      return { code, id, cancel, vehicleId };
    };
    const unpaid = await fixture();
    assert.equal((await unpaid.cancel('invalid')).status, 403);
    assert.equal((await unpaid.cancel(undefined, '   x ')).status, 400);
    const first = await unpaid.cancel();
    assert.equal(first.status, 201);
    assert.equal((await first.json()).status, 'CANCELED');
    assert.equal((await (await unpaid.cancel()).json()).changed, false);
    assert.equal((await db.query(`SELECT status FROM inventory_reservations r JOIN
      order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=$1`,
    [unpaid.id])).rows[0].status, 'RELEASED');
    const paid = await fixture(true);
    const pending = await paid.cancel();
    assert.equal(pending.status, 201);
    assert.equal((await pending.json()).status, 'CANCEL_REQUESTED');
    assert.equal((await db.query('SELECT status FROM refunds WHERE order_id=$1',
      [paid.id])).rows[0].status, 'PENDING');
    assert.equal((await (await paid.cancel()).json()).changed, false);
    assert.equal((await db.query('SELECT count(*)::int AS count FROM refunds WHERE order_id=$1',
      [paid.id])).rows[0].count, 1);
    const issued = await fixture(false, true);
    assert.equal((await issued.cancel()).status, 409);
    const handed = await fixture(false, false, true);
    assert.equal((await handed.cancel()).status, 409);
    const assigned = await fixture(false, false, false, true);
    assert.equal((await assigned.cancel()).status, 201);
    const vehicle = await db.query(`SELECT status,reserved_order_id FROM vehicle_units
      WHERE id=$1`, [assigned.vehicleId]);
    assert.equal(vehicle.rows[0].status, 'AVAILABLE');
    assert.equal(vehicle.rows[0].reserved_order_id, null);
    assert.equal(Number((await db.query(`SELECT reserved_quantity FROM inventories
      WHERE product_id=$1`, [product])).rows[0].reserved_quantity), initial + 1);
    assert.equal((await fetch(`${base}/orders/${unpaid.code}/cancel`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': 'bad' },
      body: JSON.stringify({ reason: 'No access' }) })).status, 403);
  } finally {
    for (const id of created) {
      const held = await db.query(`SELECT COALESCE(sum(r.quantity),0)::int AS quantity
        FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id
        WHERE oi.order_id=$1 AND r.status='HELD'`, [id]);
      if (held.rows[0].quantity) await db.query(`UPDATE inventories SET reserved_quantity=
        reserved_quantity-$2 WHERE product_id=(SELECT product_id FROM order_items
        WHERE order_id=$1 LIMIT 1)`, [id, held.rows[0].quantity]);
      await db.query('DELETE FROM refunds WHERE order_id=$1', [id]);
      await db.query('DELETE FROM payments WHERE order_id=$1', [id]);
      await db.query('DELETE FROM shipments WHERE order_id=$1', [id]);
      await db.query(`UPDATE vehicle_units SET status='AVAILABLE',reserved_order_id=NULL
        WHERE reserved_order_id=$1`, [id]);
      await db.query(`DELETE FROM inventory_reservations WHERE order_item_id IN
        (SELECT id FROM order_items WHERE order_id=$1)`, [id]);
      await db.query('DELETE FROM order_items WHERE order_id=$1', [id]);
      await db.query('DELETE FROM orders WHERE id=$1', [id]);
    }
    await app.close();
  }
});
