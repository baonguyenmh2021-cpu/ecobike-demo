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
  throw new Error('Cart tests require a local ecobike_test_codex_* database');
}

test('UC10 guest cart validates stock, CSRF, absolute retry, update and deletion', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const url = `http://127.0.0.1:${app.getHttpServer().address().port}/api/carts`;
  try {
    assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
    const candidate = await db.query(`SELECT p.id,p.sku,p.list_price,v.available_quantity,
      i.reserved_quantity FROM products p JOIN v_inventory v ON v.product_id=p.id
      JOIN inventories i ON i.product_id=p.id WHERE p.status='ACTIVE'
      AND v.available_quantity BETWEEN 2 AND 99 ORDER BY p.id LIMIT 1`);
    assert.equal(candidate.rowCount, 1);
    const { id, sku, available_quantity: available, reserved_quantity: reserved } = candidate.rows[0];
    const opened = await fetch(url);
    assert.equal(opened.status, 200);
    const cookie = (opened.headers.get('set-cookie') ?? '').split(';')[0];
    assert.match(cookie, /^ecobike_cart=/);
    const csrf = (await opened.json()).csrfToken;
    const post = (quantity, csrfValue = csrf) => fetch(`${url}/items`, {
      method: 'POST', headers: { cookie, 'content-type': 'application/json',
        'x-csrf-token': csrfValue }, body: JSON.stringify({ sku, quantity }) });
    assert.equal((await post(1, 'wrong')).status, 403);
    assert.equal((await post(0)).status, 400);
    assert.equal((await post(available + 1)).status, 409);
    assert.equal((await fetch(`${url}/items`, { method: 'POST', headers: { cookie,
      'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ sku: 'NOT_SOLD_SKU', quantity: 1 }) })).status, 404);
    const inactive = await db.query(`SELECT sku FROM products WHERE status<>'ACTIVE' LIMIT 1`);
    assert.equal(inactive.rowCount, 1);
    assert.equal((await fetch(`${url}/items`, { method: 'POST', headers: { cookie,
      'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ sku: inactive.rows[0].sku, quantity: 1 }) })).status, 404);
    const first = await post(2);
    assert.equal(first.status, 201);
    const cart = await first.json();
    assert.equal(cart.items.length, 1);
    assert.equal(cart.items[0].quantity, 2);
    assert.equal(Number(cart.subtotal), Number(candidate.rows[0].list_price) * 2);
    assert.equal((await post(2)).status, 201);
    const retried = await (await fetch(url, { headers: { cookie } })).json();
    assert.equal(retried.items.length, 1);
    assert.equal(retried.items[0].quantity, 2);
    const other = await (await fetch(url)).json();
    assert.equal(other.items.length, 0);
    const patch = await fetch(`${url}/items/${sku}`, { method: 'PATCH',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf },
      body: JSON.stringify({ quantity: 1 }) });
    assert.equal(patch.status, 200);
    assert.equal((await patch.json()).items[0].quantity, 1);
    assert.equal((await db.query('SELECT reserved_quantity FROM inventories WHERE product_id=$1',
      [id])).rows[0].reserved_quantity, reserved);
    const removed = await fetch(`${url}/items/${sku}`, { method: 'DELETE',
      headers: { cookie, 'x-csrf-token': csrf } });
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).items.length, 0);
  } finally { await app.close(); }
});

test('UC10 account cart belongs to its customer and uses session CSRF', async () => {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  configureHttpApp(app); await listenHttp(app);
  const db = app.get(DatabaseService);
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const username = `cart_customer_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let userId;
  try {
    assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
    const fixture = await db.query(`INSERT INTO users(username,email,role_id,status,password_hash,
      verified_at,email_verified_at) SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now()
      FROM users WHERE username='demo_user' RETURNING id`, [username, `${username}@example.test`]);
    assert.equal(fixture.rowCount, 1); userId = fixture.rows[0].id;
    const customer = await db.query(`INSERT INTO customers(user_id,full_name,email)
      VALUES ($1,'Cart fixture',$2) RETURNING id`, [userId, `${username}@example.test`]);
    const login = await fetch(`${base}/auth/login`, { method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: username, password: 'Demo@1234' }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const opened = await fetch(`${base}/carts`, { headers: { cookie } });
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get('set-cookie'), null);
    const csrf = (await opened.json()).csrfToken;
    const sku = (await db.query(`SELECT p.sku FROM products p JOIN v_inventory v
      ON v.product_id=p.id WHERE p.status='ACTIVE' AND v.available_quantity>0
      ORDER BY p.id LIMIT 1`)).rows[0].sku;
    const post = (csrfValue) => fetch(`${base}/carts/items`, { method: 'POST',
      headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrfValue },
      body: JSON.stringify({ sku, quantity: 1 }) });
    assert.equal((await post('wrong')).status, 403);
    assert.equal((await post(csrf)).status, 201);
    const stored = await db.query(`SELECT ci.quantity FROM carts c JOIN cart_items ci
      ON ci.cart_id=c.id JOIN products p ON p.id=ci.product_id
      WHERE c.customer_id=$1 AND p.sku=$2`, [customer.rows[0].id, sku]);
    assert.equal(stored.rows[0].quantity, 1);
    assert.equal((await fetch(`${base}/carts/items/${sku}`, { method: 'DELETE',
      headers: { cookie, 'x-csrf-token': csrf } })).status, 200);
  } finally {
    if (userId) await db.query(`UPDATE auth_sessions SET revoked_at=now()
      WHERE user_id=$1 AND revoked_at IS NULL`, [userId]);
    await app.close();
  }
});

test('UC10 guest/account cart exposes only published images, keeps private primary references and metadata unchanged',async()=>{
 const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);
 try{const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED,'true');const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`,products=[];
  const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
  for(let i=0;i<3;i++){const sku=`CARTMEDIA_${randomUUID().replaceAll('-','')}`,id=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES($1,'Cart image privacy fixture','ACCESSORY',$2,100,'ACTIVE') RETURNING id",[sku,category])).rows[0].id;await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity) VALUES($1,5,0,0)',[id]);products.push({id,sku});
   if(i<2)await db.query("INSERT INTO product_images(product_id,image_url,storage_key,alt_text,is_primary,sort_order) VALUES($1,'https://private-assets.example.test/original.jpg',$2,'Private source reference',true,1)",[id,`reference:${randomUUID()}`]);
   if(i===1)await db.query("INSERT INTO product_images(product_id,image_url,storage_key,alt_text,is_primary,sort_order) VALUES($1,'/assets/images/accessory-gear.webp',$2,'Published fixture asset',false,2)",[id,`published-fixture:${randomUUID()}`]);
  }
  const ids=products.map(p=>p.id),images=(await db.query('SELECT * FROM product_images WHERE product_id=ANY($1::bigint[]) ORDER BY id',[ids])).rows,stock=(await db.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY product_id',[ids])).rows;
  const username=`cm_${randomUUID().replaceAll('-','')}`,user=(await db.query("INSERT INTO users(username,email,password_hash,role_id,status,verified_at,email_verified_at) SELECT $1,$2,password_hash,role_id,'ACTIVE',now(),now() FROM users WHERE username='demo_user' RETURNING id",[username,`${username}@example.test`])).rows[0];await db.query('INSERT INTO customers(user_id,full_name,email) VALUES($1,$2,$3)',[user.id,'Cart image customer',`${username}@example.test`]);
  for(const account of [false,true]){let cookie;if(account){const login=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:username,password:'Demo@1234'})});assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];}
   const opened=await fetch(base+'/carts',{headers:cookie?{cookie}:{}});assert.equal(opened.status,200);if(!account)cookie=opened.headers.get('set-cookie').split(';')[0];const csrf=(await opened.json()).csrfToken;
   for(const p of products)assert.equal((await fetch(base+'/carts/items',{method:'POST',headers:{cookie,'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify({sku:p.sku,quantity:1})})).status,201);
   const r=await fetch(base+'/carts',{headers:{cookie}});assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/private, no-store/);const body=await r.json();assert.equal(body.items.find(x=>x.sku===products[0].sku).imageUrl,null);assert.equal(body.items.find(x=>x.sku===products[1].sku).imageUrl,'/assets/images/accessory-gear.webp');assert.equal(body.items.find(x=>x.sku===products[2].sku).imageUrl,null);assert.ok(!JSON.stringify(body).includes('private-assets.example.test'));
  }
  assert.deepEqual((await db.query('SELECT * FROM product_images WHERE product_id=ANY($1::bigint[]) ORDER BY id',[ids])).rows,images);assert.deepEqual((await db.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY product_id',[ids])).rows,stock);
 }finally{await app.close();}
});
