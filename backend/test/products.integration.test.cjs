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
  throw new Error('Product integration tests require local ecobike_test_codex_*');
}

test('UC04/05 public list, search, detail, errors and field privacy', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  try {
    const db = app.get(DatabaseService);
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/products`;
    const get = async (path = '') => { const response = await fetch(base + path); return [response.status, await response.json()]; };
    const [status, list] = await get();
    assert.equal(status, 200); assert.equal(list.items.length, 12);
    const active = await db.query("SELECT count(*)::int AS count FROM products WHERE status='ACTIVE'");
    assert.equal(list.meta.totalItems, active.rows[0].count);
    assert.equal(list.meta.page, 1); assert.equal(list.meta.totalPages, Math.ceil(active.rows[0].count / 12));
    assert.ok(list.items.every((p) => p.stock_status && !('cost_price_reference' in p)
      && (p.available_quantity === null || (Number.isInteger(p.available_quantity) && p.available_quantity >= 0))));
    const [nextStatus, next] = await get('?page=2');
    assert.equal(nextStatus, 200); assert.ok(next.items.every((p) => !list.items.some((first) => first.sku === p.sku)));
    const sku = list.items[0].sku;
    const [detailStatus, detail] = await get(`/${encodeURIComponent(sku)}`);
    assert.equal(detailStatus, 200); assert.equal(detail.data.sku, sku);
    assert.ok(Array.isArray(detail.data.images));
    assert.ok(Array.isArray(detail.data.promotionPreview));
    assert.ok(!JSON.stringify(detail).match(/cost_price_reference|quantity_on_hand|average_unit_cost|storage_key/));
    const [offerStatus, offer] = await get('/XD001');
    assert.equal(offerStatus, 200);
    assert.ok(offer.data.promotionPreview.some((promotion) => promotion.code === 'ECO10'));
    assert.ok(offer.data.promotionPreview.every((promotion) => promotion.code !== 'EXPIRED10'));
    const [searchStatus, search] = await get(`/search?q=${encodeURIComponent(sku.toLowerCase())}`);
    assert.equal(searchStatus, 200); assert.ok(search.items.some((p) => p.sku === sku));
    const [emptyStatus, empty] = await get('?q=ecobike-no-such-product-987654321');
    assert.equal(emptyStatus, 200); assert.equal(empty.meta.totalItems, 0);
    for (const path of ['?minPrice=100&maxPrice=99', '?limit=0', '?sort=arbitrary', '?categoryId=abc']) {
      const [bad] = await get(path); assert.equal(bad, 400, path);
    }
    const [missing] = await get('/MISSING-SKU-123'); assert.equal(missing, 404);
    const inactive = await db.query("SELECT sku FROM products WHERE status<>'ACTIVE' LIMIT 1");
    if (inactive.rows[0]) { const [hidden] = await get(`/${encodeURIComponent(inactive.rows[0].sku)}`); assert.equal(hidden, 404); }
  } finally { await app.close(); }
});

test('UC04/05 exact price projection preserves legacy fields and retains reference metadata privately without publishing it as an asset',async()=>{
 const {randomUUID}=require('node:crypto');assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);let publishedFixture;
 try{const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id,sku='EXACT-'+randomUUID(),exact='9999999999999999.99',id=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Exact decimal catalogue fixture','ACCESSORY',$2,$3,'ACTIVE') RETURNING id",[sku,category,exact])).rows[0].id;
 await db.query("INSERT INTO product_images(product_id,image_url,storage_key,alt_text,is_primary,sort_order) VALUES ($1,'https://unpublished.example.test/reference.jpg',$2,'Private reference',true,1)",[id,'reference:'+randomUUID()]);const imagesBefore=(await db.query('SELECT * FROM product_images WHERE product_id=$1',[id])).rows;
 const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api/products`,listResponse=await fetch(base+'?q='+encodeURIComponent(sku));assert.equal(listResponse.status,200);const list=await listResponse.json();assert.equal(list.items.length,1);assert.equal(list.items[0].list_price_exact,exact);assert.equal(typeof list.items[0].list_price,'number');assert.equal(list.items[0].primary_image_url,null);
 const detailResponse=await fetch(base+'/'+sku);assert.equal(detailResponse.status,200);const detail=(await detailResponse.json()).data;assert.equal(detail.listPriceExact,exact);assert.equal(typeof detail.listPrice,'number');assert.deepEqual(detail.images,[]);assert.deepEqual((await db.query('SELECT * FROM product_images WHERE product_id=$1',[id])).rows,imagesBefore);
 const legacySku='ASSET-'+randomUUID();publishedFixture=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Isolated public image projection fixture','ACCESSORY',$2,123.45,'ACTIVE') RETURNING id",[legacySku,category])).rows[0].id;await db.query("INSERT INTO product_images(product_id,image_url,storage_key,is_primary,sort_order) VALUES ($1,'/isolated-asset.png',$2,true,1)",[publishedFixture,'published-fixture:'+randomUUID()]);
 const visible=(await(await fetch(base+'/'+legacySku)).json()).data;assert.equal(visible.images[0].url,'/isolated-asset.png');assert.equal((await(await fetch(base+'?q='+encodeURIComponent(legacySku))).json()).items[0].primary_image_url,'/isolated-asset.png');
 }finally{if(publishedFixture){const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);await db.query("UPDATE products SET status='INACTIVE' WHERE id=$1",[publishedFixture]);}await app.close()}
});
