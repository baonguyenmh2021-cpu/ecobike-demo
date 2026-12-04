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
  throw new Error('Inventory issue tests require local ecobike_test_codex_* database');
}
process.env.OTP_SECRET = 'test-only-inventory-secret-of-32-characters';

test('UC28 issues a confirmed accessory reservation once, with one movement', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    const actualDb = (await db.query('SELECT current_database() AS name')).rows[0].name;
    assert.equal(actualDb, process.env.DB_NAME);
    const stock = (await db.query(`SELECT i.product_id,i.quantity_on_hand,i.reserved_quantity,
      i.average_unit_cost FROM inventories i JOIN products p ON p.id=i.product_id
      WHERE p.product_kind='ACCESSORY' AND i.average_unit_cost IS NOT NULL
      AND i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity>=1
      ORDER BY i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity DESC LIMIT 1`)).rows[0];
    assert.ok(stock, 'test DB needs one stocked accessory');
    const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_phone,shipping_address,subtotal,total_amount,placed_at,
      fulfillment_method,hold_expires_at)
      VALUES ($1,'ONLINE','CONFIRMED','UNPAID','Test Buyer','0900000001','Test address',
      100,100,now(),'DELIVERY',now()+interval '30 minutes') RETURNING id`, [code]);
    const orderId = order.rows[0].id;
    const item = await db.query(`INSERT INTO order_items(order_id,product_id,quantity,
      unit_price,sku_snapshot,name_snapshot) VALUES ($1,$2,1,100,'TEST','Test accessory')
      RETURNING id`, [orderId, stock.product_id]);
    const reservation = await db.query(`INSERT INTO inventory_reservations
      (order_item_id,quantity,status,expires_at,operation_key)
      VALUES ($1,1,'HELD',now()+interval '30 minutes',$2) RETURNING id`,
    [item.rows[0].id, `hold:${code}`]);
    assert.equal((await db.query(`UPDATE inventories SET reserved_quantity=reserved_quantity+1
      WHERE product_id=$1 AND quantity_on_hand-reserved_quantity-quarantine_quantity>=1`,
    [stock.product_id])).rowCount, 1);
    const target = `${base}/inventory/reservations/${reservation.rows[0].id}`;
    assert.equal((await fetch(target)).status, 401);
    async function login(identifier) {
      const response = await fetch(`${base}/auth/login`, { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password: 'Demo@1234' }) });
      assert.equal(response.status, 200);
      return (response.headers.get('set-cookie') ?? '').split(';')[0];
    }
    assert.equal((await fetch(target, { headers: { cookie: await login('demo_user') } })).status, 403);
    const cookie = await login('demo_warehouse');
    const session = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
    assert.ok(session.permissions.includes('UC28'));
    const list = await (await fetch(`${base}/inventory/reservations`, { headers: { cookie } })).json();
    assert.ok(list.reservations.some((row) => row.id === reservation.rows[0].id));
    const issue = (csrf = session.csrfToken, body = {}) => fetch(`${target}/issue`, {
      method: 'POST', headers: { cookie, 'x-csrf-token': csrf,
        'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal((await issue('wrong')).status, 403);
    assert.equal((await issue(session.csrfToken, { vehicleUnitId: '1' })).status, 400);
    const [first, second] = await Promise.all([issue(), issue()]);
    assert.equal(first.status, 201); assert.equal(second.status, 201);
    const outcomes = [await first.json(), await second.json()];
    assert.deepEqual(outcomes.map((row) => row.changed).sort(), [false, true]);
    assert.equal((await (await issue()).json()).changed, false);
    const after = (await db.query(`SELECT quantity_on_hand,reserved_quantity FROM inventories
      WHERE product_id=$1`, [stock.product_id])).rows[0];
    assert.equal(after.quantity_on_hand, stock.quantity_on_hand - 1);
    assert.equal(after.reserved_quantity, stock.reserved_quantity);
    const issued = (await db.query(`SELECT o.status AS order_status,r.status AS reservation_status,
      oi.cogs_amount,sm.signed_qty,sm.unit_cost,count(*) OVER ()::int AS movement_count
      FROM orders o JOIN order_items oi ON oi.order_id=o.id
      JOIN inventory_reservations r ON r.order_item_id=oi.id
      JOIN stock_movements sm ON sm.operation_key=$2 WHERE o.id=$1`,
    [orderId, `order-item-issue:${item.rows[0].id}`])).rows[0];
    assert.equal(issued.order_status, 'PICKED');
    assert.equal(issued.reservation_status, 'ISSUED');
    assert.equal(issued.signed_qty, -1);
    assert.equal(Number(issued.unit_cost), Number(stock.average_unit_cost));
    assert.equal(Number(issued.cogs_amount), Number(stock.average_unit_cost));
    assert.equal(issued.movement_count, 1);
  } finally { await app.close(); }
});

test('UC28 assigns the selected vehicle serial and snapshots its actual cost', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,
      process.env.DB_NAME);
    const candidate = (await db.query(`SELECT i.product_id,i.quantity_on_hand,
      i.reserved_quantity,v.id AS vehicle_id,v.actual_cost FROM inventories i
      JOIN products p ON p.id=i.product_id JOIN vehicle_units v ON v.product_id=p.id
      WHERE p.product_kind='VEHICLE' AND v.status='AVAILABLE'
      AND v.actual_cost IS NOT NULL AND i.quantity_on_hand-i.reserved_quantity-
      i.quarantine_quantity>=1 AND NOT EXISTS
      (SELECT 1 FROM order_items oi WHERE oi.vehicle_unit_id=v.id)
      ORDER BY i.quantity_on_hand DESC LIMIT 1`)).rows[0];
    assert.ok(candidate, 'test DB needs one available vehicle');
    const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_phone,shipping_address,subtotal,total_amount,placed_at,
      fulfillment_method,hold_expires_at)
      VALUES ($1,'ONLINE','CONFIRMED','UNPAID','Test Buyer','0900000001','Test address',
      100,100,now(),'DELIVERY',now()+interval '30 minutes') RETURNING id`, [code]);
    const item = await db.query(`INSERT INTO order_items(order_id,product_id,quantity,
      unit_price,sku_snapshot,name_snapshot) VALUES ($1,$2,1,100,'TEST','Test vehicle')
      RETURNING id`, [order.rows[0].id, candidate.product_id]);
    const reservation = await db.query(`INSERT INTO inventory_reservations
      (order_item_id,quantity,status,expires_at,operation_key)
      VALUES ($1,1,'HELD',now()+interval '30 minutes',$2) RETURNING id`,
    [item.rows[0].id, `hold:${code}`]);
    assert.equal((await db.query(`UPDATE inventories SET reserved_quantity=reserved_quantity+1
      WHERE product_id=$1 AND quantity_on_hand-reserved_quantity-quarantine_quantity>=1`,
    [candidate.product_id])).rowCount, 1);
    const login = await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: 'demo_warehouse', password: 'Demo@1234' }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const session = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
    const url = `${base}/inventory/reservations/${reservation.rows[0].id}`;
    const vehicles = await (await fetch(`${url}/vehicles`, { headers: { cookie } })).json();
    assert.ok(vehicles.vehicles.some((v) => v.id === candidate.vehicle_id));
    const issue = (vehicleUnitId) => fetch(`${url}/issue`, { method: 'POST',
      headers: { cookie, 'x-csrf-token': session.csrfToken,
        'content-type': 'application/json' }, body: JSON.stringify({ vehicleUnitId }),
    });
    assert.equal((await issue(undefined)).status, 409);
    const response = await issue(candidate.vehicle_id);
    assert.equal(response.status, 201);
    assert.equal((await response.json()).changed, true);
    const issued = (await db.query(`SELECT o.status AS order_status,r.status AS hold_status,
      oi.vehicle_unit_id,oi.cogs_amount,v.status AS vehicle_status,v.reserved_order_id,
      sm.vehicle_unit_id AS movement_vehicle,sm.signed_qty
      FROM orders o JOIN order_items oi ON oi.order_id=o.id
      JOIN inventory_reservations r ON r.order_item_id=oi.id
      JOIN vehicle_units v ON v.id=oi.vehicle_unit_id
      JOIN stock_movements sm ON sm.operation_key=$2 WHERE o.id=$1`,
    [order.rows[0].id, `order-item-issue:${item.rows[0].id}`])).rows[0];
    assert.equal(issued.order_status, 'PICKED');
    assert.equal(issued.hold_status, 'ISSUED');
    assert.equal(issued.vehicle_unit_id, candidate.vehicle_id);
    assert.equal(issued.vehicle_status, 'ALLOCATED');
    assert.equal(issued.reserved_order_id, order.rows[0].id);
    assert.equal(issued.movement_vehicle, candidate.vehicle_id);
    assert.equal(issued.signed_qty, -1);
    assert.equal(Number(issued.cogs_amount), Number(candidate.actual_cost));
    const detail = await (await fetch(url, { headers: { cookie } })).json();
    const frame = (await db.query(`SELECT frame_number FROM vehicle_units WHERE id=$1`,
      [candidate.vehicle_id])).rows[0].frame_number;
    assert.equal(detail.vehicleFrameNumber, frame);
  } finally { await app.close(); }
});

test('UC28 keeps a multi-line order confirmed until every reservation is issued', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,
      process.env.DB_NAME);
    const stock = (await db.query(`SELECT i.product_id,i.quantity_on_hand,
      i.reserved_quantity FROM inventories i JOIN products p ON p.id=i.product_id
      WHERE p.product_kind='ACCESSORY' AND i.average_unit_cost IS NOT NULL
      AND i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity>=2
      ORDER BY i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity DESC
      LIMIT 1`)).rows[0];
    assert.ok(stock, 'test DB needs two available accessories');
    const code = `ORD${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const order = await db.query(`INSERT INTO orders(code,channel,status,payment_status,
      receiver_name,receiver_phone,shipping_address,subtotal,total_amount,placed_at,
      fulfillment_method,hold_expires_at)
      VALUES ($1,'ONLINE','CONFIRMED','UNPAID','Test Buyer','0900000001','Test address',
      200,200,now(),'DELIVERY',now()+interval '30 minutes') RETURNING id`, [code]);
    const holds = [];
    for (let index = 0; index < 2; index++) {
      const item = await db.query(`INSERT INTO order_items(order_id,product_id,quantity,
        unit_price,sku_snapshot,name_snapshot)
        VALUES ($1,$2,1,100,'TEST','Test accessory') RETURNING id`,
      [order.rows[0].id, stock.product_id]);
      const hold = await db.query(`INSERT INTO inventory_reservations
        (order_item_id,quantity,status,expires_at,operation_key)
        VALUES ($1,1,'HELD',now()+interval '30 minutes',$2) RETURNING id`,
      [item.rows[0].id, `hold:${code}:${index}`]);
      holds.push(hold.rows[0].id);
    }
    assert.equal((await db.query(`UPDATE inventories SET reserved_quantity=reserved_quantity+2
      WHERE product_id=$1 AND quantity_on_hand-reserved_quantity-quarantine_quantity>=2`,
    [stock.product_id])).rowCount, 1);
    const login = await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: 'demo_warehouse', password: 'Demo@1234' }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const session = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
    const issue = (id) => fetch(`${base}/inventory/reservations/${id}/issue`, {
      method: 'POST', headers: { cookie, 'x-csrf-token': session.csrfToken,
        'content-type': 'application/json' }, body: '{}',
    });
    assert.equal((await issue(holds[0])).status, 201);
    assert.equal((await db.query('SELECT status FROM orders WHERE id=$1',
      [order.rows[0].id])).rows[0].status, 'CONFIRMED');
    assert.equal((await issue(holds[1])).status, 201);
    assert.equal((await db.query('SELECT status FROM orders WHERE id=$1',
      [order.rows[0].id])).rows[0].status, 'PICKED');
    const movements = (await db.query(`SELECT count(*)::int AS count FROM stock_movements
      WHERE source_type='ORDER' AND source_id=$1 AND movement_type='SALE_ISSUE'`,
    [order.rows[0].id])).rows[0];
    assert.equal(movements.count, 2);
    const inventory = (await db.query(`SELECT quantity_on_hand,reserved_quantity
      FROM inventories WHERE product_id=$1`, [stock.product_id])).rows[0];
    assert.equal(inventory.quantity_on_hand, stock.quantity_on_hand - 2);
    assert.equal(inventory.reserved_quantity, stock.reserved_quantity);
  } finally { await app.close(); }
});
