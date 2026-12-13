require('reflect-metadata');
const assert=require('node:assert/strict'),{test}=require('node:test');
const {NestFactory}=require('@nestjs/core'),{AppModule}=require('../dist/app.module');
const {DatabaseService}=require('../dist/database/database.service');
const {configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');
const {listenHttp}=require('./helpers/listen-http.cjs');
const {createCatalogPrecisionFixture,retireCatalogPrecisionFixture}=require('./helpers/catalog-precision-fixture.cjs');
test('UC04/05 exact promotion money and adjacent-decimal filter boundaries preserve read-only source and legacy fields',async()=>{
  assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);
  const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);const db=app.get(DatabaseService);let f;
  const pool={connect:()=>db.acquireClient()};
  try{
    f=await createCatalogPrecisionFixture(pool);const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api/products`;
    const before=(await db.query('SELECT * FROM promotions WHERE id=ANY($1::bigint[]) ORDER BY id',[f.ids])).rows;
    const response=await fetch(`${base}/${f.sku}`);assert.equal(response.status,200);const detail=(await response.json()).data;
    const ownOffers=detail.promotionPreview.filter(p=>Object.values(f.codes).includes(p.code));
    assert.deepEqual(ownOffers.map(p=>p.code).sort(),[f.codes.fixed,f.codes.percent,f.codes.nullable].sort());
    const fixed=ownOffers.find(p=>p.code===f.codes.fixed),percent=ownOffers.find(p=>p.code===f.codes.percent),nullable=ownOffers.find(p=>p.code===f.codes.nullable);
    for(const key of ['discountValue','minOrder','maxDiscount'])assert.equal(typeof fixed[key],'number');
    assert.equal(fixed.discountValueExact,'9999999999999999.99');assert.equal(fixed.minOrderExact,'9999999999999999.98');assert.equal(fixed.maxDiscountExact,'9999999999999999.99');assert.equal(percent.discountValueExact,'12.50');assert.equal(percent.maxDiscountExact,'9999999999999999.97');assert.equal(nullable.minOrderExact,null);assert.equal(nullable.maxDiscountExact,null);
    assert.equal(JSON.stringify(detail).includes('cost_price_reference'),false);
    for(const route of ['', '/search']){
      const query=`?q=${encodeURIComponent(f.sku)}&minPrice=9999999999999999.99&maxPrice=9999999999999999.98`;
      assert.equal((await fetch(base+route+query)).status,400);
      const valid=await fetch(base+route+`?q=${f.sku}&minPrice=9999999999999999.98&maxPrice=9999999999999999.99`);assert.equal(valid.status,200);assert.equal((await valid.json()).items[0].list_price_exact,'9999999999999999.99');
      const outside=await fetch(base+route+`?q=${f.sku}&maxPrice=9999999999999999.98`);assert.equal(outside.status,200);assert.equal((await outside.json()).items.length,0);
    }
    assert.deepEqual((await db.query('SELECT * FROM promotions WHERE id=ANY($1::bigint[]) ORDER BY id',[f.ids])).rows,before);
  }finally{await retireCatalogPrecisionFixture(pool,f);await app.close();}
});
