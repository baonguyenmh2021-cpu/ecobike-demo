const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { OrdersService } = require('../dist/modules/orders/orders.service.js');
const { CartsService } = require('../dist/modules/carts/carts.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Checkout tests require a local ecobike_test_codex_* database');
}

test('UC11 locks the last item, holds once and replays the same checkout key', async () => {
  const priorTax = process.env.CHECKOUT_TAX_RATE_PERCENT;
  const priorFee = process.env.CHECKOUT_DELIVERY_FEE_VND;
  process.env.CHECKOUT_TAX_RATE_PERCENT = '10';
  process.env.CHECKOUT_DELIVERY_FEE_VND = '20000';
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const sku = `CHECKOUT_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  try {
    const fixture = await db.query(`INSERT INTO products(sku,name,product_kind,category_id,
      brand_id,vehicle_type_id,list_price,cost_price_reference,warranty_months,
      battery_warranty_months,warranty_policy_version,status,description,color)
      SELECT $1,'Checkout fixture',product_kind,category_id,brand_id,vehicle_type_id,
      500000,cost_price_reference,warranty_months,battery_warranty_months,
      warranty_policy_version,'ACTIVE',description,color
      FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1 RETURNING id`, [sku]);
    assert.equal(fixture.rowCount, 1);
    const productId = fixture.rows[0].id;
    await db.query(`INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,
      quarantine_quantity,min_quantity) VALUES ($1,1,0,0,1)`, [productId]);
    const cart = async () => {
      const opened = await fetch(`${base}/carts`);
      const cookie = (opened.headers.get('set-cookie') ?? '').split(';')[0];
      const csrf = (await opened.json()).csrfToken;
      assert.match(cookie, /^ecobike_cart=/);
      const added = await fetch(`${base}/carts/items`, { method: 'POST',
        headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf },
        body: JSON.stringify({ sku, quantity: 1 }) });
      assert.equal(added.status, 201);
      const quoted = await fetch(`${base}/orders/quote?fulfillmentMethod=PICKUP`,
        { headers: { cookie } });
      assert.equal(quoted.status, 200);
      return { cookie, csrf, quote: await quoted.json() };
    };
    const [first, second] = await Promise.all([cart(), cart()]);
    assert.equal(first.quote.total, '550000.00');
    assert.equal(first.quote.items[0].taxAmount, '50000.00');
    const savedPolicy = [process.env.NODE_ENV, process.env.CHECKOUT_TAX_RATE_PERCENT,
      process.env.CHECKOUT_DELIVERY_FEE_VND];
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.CHECKOUT_TAX_RATE_PERCENT;
      delete process.env.CHECKOUT_DELIVERY_FEE_VND;
      const identity = await app.get(CartsService).identity(first.cookie, false);
      await assert.rejects(app.get(OrdersService).quote(identity, 'PICKUP'),
        (error) => error.getStatus() === 503);
    } finally {
      for (const [index, name] of ['NODE_ENV', 'CHECKOUT_TAX_RATE_PERCENT',
        'CHECKOUT_DELIVERY_FEE_VND'].entries()) {
        if (savedPolicy[index] === undefined) delete process.env[name];
        else process.env[name] = savedPolicy[index];
      }
    }
    const body = (quoteHash) => ({ receiverName: 'Test Customer',
      receiverPhone: '0900000001', receiverEmail: 'checkout@example.test',
      fulfillmentMethod: 'PICKUP',
      paymentPreference: 'PAY_AT_PICKUP', quoteHash });
    const key1 = randomUUID(); const key2 = randomUUID();
    const place = (actor, key) => fetch(`${base}/orders`, { method: 'POST',
      headers: { cookie: actor.cookie, 'content-type': 'application/json',
        'x-csrf-token': actor.csrf, 'idempotency-key': key },
      body: JSON.stringify(body(actor.quote.quoteHash)) });
    assert.equal((await place(first, 'bad-key')).status, 400);
    const invalidAddress = await fetch(`${base}/orders`, { method: 'POST',
      headers: { cookie: first.cookie, 'content-type': 'application/json',
        'x-csrf-token': first.csrf, 'idempotency-key': randomUUID() },
      body: JSON.stringify({ ...body(first.quote.quoteHash), fulfillmentMethod: 'DELIVERY',
        paymentPreference: 'COD' }) });
    assert.equal(invalidAddress.status, 400);
    assert.equal((await fetch(`${base}/orders`, { method: 'POST',
      headers: { cookie: first.cookie, 'content-type': 'application/json',
        'x-csrf-token': first.csrf, 'idempotency-key': randomUUID() },
      body: JSON.stringify({ ...body(first.quote.quoteHash), receiverEmail: '' }) })).status, 400);
    const results = await Promise.all([place(first, key1), place(second, key2)]);
    assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
    const winner = results[0].status === 201 ? first : second;
    const winnerKey = results[0].status === 201 ? key1 : key2;
    const created = await (results[0].status === 201 ? results[0] : results[1]).json();
    assert.equal(created.status, 'PLACED');
    assert.equal(created.paymentStatus, 'UNPAID');
    assert.equal(created.total, '550000.00');
    assert.equal((await (await fetch(`${base}/carts`,
      { headers: { cookie: winner.cookie } })).json()).items.length, 0);
    const replay = await place(winner, winnerKey);
    assert.equal(replay.status, 201);
    assert.equal((await replay.json()).id, created.id);
    const orders = await db.query(`SELECT count(*)::int AS count FROM orders WHERE id=$1`, [created.id]);
    assert.equal(orders.rows[0].count, 1);
    const hold = await db.query(`SELECT r.status,r.quantity,i.reserved_quantity,
      o.hold_expires_at>now() AS active,o.tax_amount,oi.tax_amount AS line_tax
      FROM inventory_reservations r
      JOIN order_items oi ON oi.id=r.order_item_id JOIN orders o ON o.id=oi.order_id
      JOIN inventories i ON i.product_id=oi.product_id WHERE o.id=$1`, [created.id]);
    assert.equal(hold.rowCount, 1);
    assert.equal(hold.rows[0].status, 'HELD');
    assert.equal(hold.rows[0].quantity, 1);
    assert.equal(hold.rows[0].reserved_quantity, 1);
    assert.equal(hold.rows[0].active, true);
    assert.equal(Number(hold.rows[0].tax_amount), 50000);
    assert.equal(Number(hold.rows[0].line_tax), 50000);
    await db.query(`UPDATE inventory_reservations SET created_at=now()-interval '2 minutes',
      expires_at=now()-interval '1 minute' WHERE order_item_id IN (
      SELECT id FROM order_items WHERE order_id=$1)`, [created.id]);
    await db.query(`UPDATE orders SET hold_expires_at=now()-interval '1 minute'
      WHERE id=$1`, [created.id]);
    const loser = results[0].status === 409 ? first : second;
    const loserKey = results[0].status === 409 ? key1 : key2;
    const next = await place(loser, loserKey);
    assert.equal(next.status, 201);
    const nextOrder = await next.json();
    assert.notEqual(nextOrder.id, created.id);
    assert.equal((await place(loser, loserKey)).status, 201);
    const old = await db.query(`SELECT o.status,r.status AS hold_status FROM orders o
      JOIN order_items oi ON oi.order_id=o.id JOIN inventory_reservations r
      ON r.order_item_id=oi.id WHERE o.id=$1`, [created.id]);
    assert.equal(old.rows[0].status, 'CANCELED');
    assert.equal(old.rows[0].hold_status, 'RELEASED');
    const final = await db.query(`SELECT reserved_quantity FROM inventories
      WHERE product_id=$1`, [productId]);
    assert.equal(final.rows[0].reserved_quantity, 1);
    const alertsBeforeSweep = await db.query("SELECT id,status FROM notifications WHERE channel='INVENTORY' AND recipient=$1", [productId]);
    assert.equal(alertsBeforeSweep.rows.length, 1, 'Replacing an expired hold in one transaction must not open another low-stock episode');
    assert.equal(alertsBeforeSweep.rows[0].status, 'OPEN');
    await db.query(`UPDATE inventory_reservations SET created_at=now()-interval '2 minutes',
      expires_at=now()-interval '1 minute' WHERE order_item_id IN (
      SELECT id FROM order_items WHERE order_id=$1)`, [nextOrder.id]);
    await db.query(`UPDATE orders SET hold_expires_at=now()-interval '1 minute'
      WHERE id=$1`, [nextOrder.id]);
    const sweeper = app.get(OrdersService);
    assert.equal(await sweeper.releaseExpiredBatch(5, productId), 1);
    assert.equal(await sweeper.releaseExpiredBatch(5, productId), 0);
    assert.equal((await db.query(`SELECT reserved_quantity FROM inventories
      WHERE product_id=$1`, [productId])).rows[0].reserved_quantity, 0);
    const recoveredAlert = await db.query('SELECT status FROM notifications WHERE id=$1', [alertsBeforeSweep.rows[0].id]);
    assert.equal(recoveredAlert.rows[0].status, 'RESOLVED');
  } finally {
    if (priorTax === undefined) delete process.env.CHECKOUT_TAX_RATE_PERCENT;
    else process.env.CHECKOUT_TAX_RATE_PERCENT = priorTax;
    if (priorFee === undefined) delete process.env.CHECKOUT_DELIVERY_FEE_VND;
    else process.env.CHECKOUT_DELIVERY_FEE_VND = priorFee;
    await app.close();
  }
});

test('UC11 rejects an outdated price quote without creating a hold', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const sku = `STALE_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  try {
    const fixture = await db.query(`INSERT INTO products(sku,name,product_kind,
      category_id,brand_id,vehicle_type_id,list_price,status)
      SELECT $1,'Stale quote fixture',product_kind,category_id,brand_id,
      vehicle_type_id,100000,'ACTIVE' FROM products WHERE status='ACTIVE'
      ORDER BY id LIMIT 1 RETURNING id`, [sku]);
    const id = fixture.rows[0].id;
    await db.query(`INSERT INTO inventories(product_id,quantity_on_hand)
      VALUES ($1,2)`, [id]);
    const opened = await fetch(`${base}/carts`);
    const cookie = (opened.headers.get('set-cookie') ?? '').split(';')[0];
    const csrf = (await opened.json()).csrfToken;
    assert.equal((await fetch(`${base}/carts/items`, { method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ sku, quantity: 1 }) })).status, 201);
    const quote = await (await fetch(`${base}/orders/quote?fulfillmentMethod=PICKUP`,
      { headers: { cookie } })).json();
    await db.query('UPDATE products SET list_price=101000 WHERE id=$1', [id]);
    const placed = await fetch(`${base}/orders`, { method: 'POST',
      headers: { cookie, 'content-type': 'application/json',
        'x-csrf-token': csrf, 'idempotency-key': randomUUID() },
      body: JSON.stringify({ receiverName: 'Test Customer', receiverPhone: '0900000001',
        receiverEmail: 'stale@example.test',
        fulfillmentMethod: 'PICKUP', paymentPreference: 'PAY_AT_PICKUP',
        quoteHash: quote.quoteHash }) });
    assert.equal(placed.status, 409);
    assert.equal((await db.query(`SELECT reserved_quantity FROM inventories
      WHERE product_id=$1`, [id])).rows[0].reserved_quantity, 0);
    assert.equal((await db.query(`SELECT count(*)::int AS count FROM order_items
      WHERE product_id=$1`, [id])).rows[0].count, 0);
  } finally { await app.close(); }
});
