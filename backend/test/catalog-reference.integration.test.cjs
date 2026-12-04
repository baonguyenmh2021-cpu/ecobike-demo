const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Catalog reference test requires a local ecobike_test_codex_* database');
}

test('public reference APIs reflect PostgreSQL without exposing inactive brands', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app);
  await listenHttp(app);
  try {
    const db = app.get(DatabaseService);
    const port = app.getHttpServer().address().port;
    const get = async (path) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/${path}`);
      assert.equal(response.status, 200);
      return (await response.json()).data;
    };
    const categories = await get('categories');
    const brands = await get('brands');
    const vehicleTypes = await get('vehicle-types');
    const flatten = (items) => items.flatMap((item) => [item,
      ...flatten(item.children ?? [])]);
    const flat = flatten(categories);
    const ids = new Set(flat.map((item) => item.id));
    assert.equal(ids.size, flat.length);
    for (const category of flat) {
      if (category.parentId) assert.ok(ids.has(category.parentId));
    }
    const counts = await db.query(`
      SELECT
        (SELECT count(*)::int FROM product_categories) AS categories,
        (SELECT count(*)::int FROM brands WHERE status='ACTIVE') AS brands,
        (SELECT count(*)::int FROM vehicle_types) AS vehicle_types
    `);
    assert.equal(flat.length, counts.rows[0].categories);
    assert.equal(brands.length, counts.rows[0].brands);
    assert.equal(vehicleTypes.length, counts.rows[0].vehicle_types);
    assert.deepEqual(vehicleTypes.map((item) => item.code).sort(),
      ['BICYCLE', 'E_BICYCLE', 'E_MOTORBIKE']);
    assert.ok(brands.every((item) => !('status' in item)));
  } finally {
    await app.close();
  }
});
