require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { DatabaseService } = require('../dist/database/database.service');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app');
const { listenHttp } = require('./helpers/listen-http.cjs');

test('public catalogue exposes only orderable stock from one live statement; zero and missing inventory stay distinct', async () => {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(process.env.DB_NAME ?? '', /^ecobike_test_codex_[a-z0-9_]+$/);
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DB_HOST));
  for (const key of ['PRICING_WORKER_ENABLED', 'INVENTORY_ALERT_WORKER_ENABLED', 'NOTIFICATION_WORKER_ENABLED', 'HOLD_SWEEP_ENABLED']) assert.equal(process.env[key], 'false');
  const app = await NestFactory.create(AppModule, { logger: false });
  configureHttpApp(app); await listenHttp(app);
  try {
    const db = app.get(DatabaseService), prefix = `STOCK-${randomUUID()}`;
    assert.equal((await db.query('SELECT current_database() name')).rows[0].name, process.env.DB_NAME);
    const category = (await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
    const threshold = Number((await db.query("SELECT setting_value FROM system_settings WHERE setting_key='PUBLIC_LOW_STOCK_THRESHOLD'")).rows[0]?.setting_value ?? 3);
    assert.ok(Number.isSafeInteger(threshold) && threshold >= 0 && threshold < 2147483600);
    const fixtures = [
      { name: 'available', physical: threshold + 20, reserved: 4, quarantine: 6, expected: threshold + 10, status: 'IN_STOCK' },
      { name: 'low', physical: 8, reserved: 3, quarantine: 3, expected: 2, status: threshold >= 2 ? 'LOW_STOCK' : 'IN_STOCK' },
      { name: 'protected', physical: 8, reserved: 5, quarantine: 3, expected: 0, status: 'OUT_OF_STOCK' },
      { name: 'empty', physical: 0, reserved: 0, quarantine: 0, expected: 0, status: 'OUT_OF_STOCK' },
      { name: 'missing', expected: null, status: 'UNKNOWN' },
    ];
    const ids = [];
    for (const f of fixtures) {
      // Projection-only fixtures. No sales, receipt or ledger acceptance is implied.
      assert.equal((await db.query('SELECT current_database() name')).rows[0].name, process.env.DB_NAME);
      f.sku = `${prefix}-${f.name}`;
      f.id = (await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES($1,$2,'ACCESSORY',$3,120000,'ACTIVE') RETURNING id", [f.sku, f.name, category])).rows[0].id;
      ids.push(f.id);
      if (f.physical !== undefined) await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost) VALUES($1,$2,$3,$4,50000)', [f.id, f.physical, f.reserved, f.quarantine]);
    }
    const snapshot = async () => (await db.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY product_id', [ids])).rows;
    const before = await snapshot();
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/products`;
    const get = async path => {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const data = await response.json();
      assert.doesNotMatch(JSON.stringify(data), /quantity_on_hand|reserved_quantity|quarantine_quantity|average_unit_cost|actual_cost|cost_price_reference|storage_key|frame_number/);
      return data;
    };
    for (const route of ['', '/search']) {
      const list = await get(`${route}?q=${prefix}&limit=2`);
      assert.equal(list.meta.totalItems, 5); assert.equal(list.meta.totalPages, 3);
      const all = [];
      for (let page = 1; page <= 3; page++) all.push(...(await get(`${route}?q=${prefix}&limit=2&page=${page}`)).items);
      assert.equal(new Set(all.map(x => x.sku)).size, 5);
      for (const f of fixtures) {
        const item = all.find(x => x.sku === f.sku);
        assert.equal(item.available_quantity, f.expected);
        assert.equal(item.stock_status, f.status);
        assert.equal(item.can_add_to_cart, (f.expected ?? 0) > 0);
        assert.equal(item.list_price_exact, '120000.00');
      }
    }
    for (const f of fixtures) {
      const detail = (await get(`/${f.sku}`)).data;
      assert.equal(detail.availableQuantity, f.expected);
      assert.equal(detail.stockStatus, f.status);
      assert.equal(detail.canAddToCart, (f.expected ?? 0) > 0);
      assert.equal(detail.productKind, 'ACCESSORY');
    }
    assert.deepEqual(await snapshot(), before, 'Public reads must not mutate stock/version/cost');
  } finally { await app.close(); }
});
