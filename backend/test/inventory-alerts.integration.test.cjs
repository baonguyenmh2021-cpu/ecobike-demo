const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');
const {AppModule}=require('../dist/app.module');
const {DatabaseService}=require('../dist/database/database.service');
const {configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');

test('UC29 internal stock monitoring uses SKU thresholds, separates missing inventory and never writes on GET',async()=>{
  assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);
  assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));
  const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);
  const db=app.get(DatabaseService),base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`,prefix=`UC29-${randomUUID()}`;
  const ids=[];
  try {
    assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
    const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
    for(let n=0;n<24;n++){
      const id=(await db.query(`INSERT INTO products(sku,name,product_kind,category_id,list_price,status)
        VALUES ($1,$2,'ACCESSORY',$3,100,'ACTIVE') RETURNING id`,[`${prefix}-${n}`,`Stock fixture ${n}`,category])).rows[0].id;ids.push(id);
      // 21 low, one at threshold, one zero-threshold, one missing inventory.
      if(n!==23)await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,$2,$3,$4,$5)',
        [id,n<21?10:5,n<21?4:0,n<21?3:0,n<21?5:n===21?5:0]);
    }
    async function login(identifier){const r=await fetch(`${base}/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier,password:'Demo@1234'})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}
    assert.equal((await fetch(`${base}/inventory/alerts`)).status,401);
    assert.equal((await fetch(`${base}/inventory/alerts`,{headers:{cookie:await login('demo_user')}})).status,403);
    const cookie=await login('demo_warehouse'),get=q=>fetch(`${base}/inventory/alerts?${q}`,{headers:{cookie}});
    for(const q of ['page=0','page=1&page=2','state=OK','state=LOW&state=LOW','secret=1','q='+ 'a'.repeat(101)]) assert.equal((await get(q)).status,400);
    const snapshot=async()=>({stock:(await db.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY product_id',[ids])).rows,
      counts:(await db.query('SELECT (SELECT count(*) FROM notifications) notifications,(SELECT count(*) FROM purchase_orders) orders,(SELECT count(*) FROM audit_logs) audit')).rows[0]});
    const before=await snapshot();
    const firstResponse=await get(`q=${prefix}`);assert.equal(firstResponse.status,200);
    const first=await firstResponse.json();assert.equal(first.total,22);assert.equal(first.low,21);assert.equal(first.inconsistent,1);assert.equal(first.entries.length,20);
    const second=await (await get(`q=${prefix}&page=2`)).json();assert.equal(second.entries.length,2);
    assert.equal(new Set([...first.entries,...second.entries].map(row=>row.id)).size,22);
    assert.deepEqual([...first.entries,...second.entries].map(row=>row.id),[ids[23],...ids.slice(0,21).reverse()],'Pages must follow numeric product ID descending');
    const low=await (await get(`q=${prefix}&state=LOW`)).json();assert.equal(low.total,21);
    for(const row of low.entries){assert.equal(row.available,'3');assert.equal(row.shortfall,'2');assert.equal(row.minimum,5);assert.ok(!('average_unit_cost' in row));}
    const inconsistent=await (await get(`q=${prefix}&state=INCONSISTENT`)).json();assert.equal(inconsistent.total,1);
    assert.equal(inconsistent.entries[0].available,null);assert.equal(inconsistent.entries[0].shortfall,null);
    assert.equal((await (await get(`q=${prefix}&page=999`)).json()).entries.length,0);
    assert.equal((await (await get('q=%25_%27')).json()).total,0,'Search treats wildcard/SQL characters literally');
    assert.deepEqual(await snapshot(),before,'GET cannot write stock, notifications, PO or audit');
    await assert.rejects(db.query('UPDATE inventories SET reserved_quantity=quantity_on_hand+1 WHERE product_id=$1',[ids[0]]),error=>error.code==='23514');
    assert.deepEqual(await snapshot(),before,'Invalid stock is rejected with constraints intact');
  }finally{
    if((await db.query('SELECT current_database() name')).rows[0].name===process.env.DB_NAME){
      await db.query('DELETE FROM inventories WHERE product_id=ANY($1::bigint[])',[ids]);
      await db.query('DELETE FROM products WHERE id=ANY($1::bigint[])',[ids]);
    }
    await app.close();
  }
});
