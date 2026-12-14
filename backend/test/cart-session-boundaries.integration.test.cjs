const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');
const {AppModule}=require('../dist/app.module.js');
const {DatabaseService}=require('../dist/database/database.service.js');
const {configureHttpApp}=require('../dist/common/bootstrap/configure-http-app.js');
assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);
assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));
async function setup(guest=false){
 const app=await NestFactory.create(AppModule,{logger:['error']});configureHttpApp(app);await listenHttp(app);
 const db=app.get(DatabaseService),base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`;
 try{
  assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
  const suffix=randomUUID().replaceAll('-','').slice(0,12),username=`cartlive_${suffix}`;
  const user=(await db.query("INSERT INTO users(username,email,password_hash,role_id,status,verified_at,email_verified_at) SELECT $1,$2,password_hash,role_id,'ACTIVE',now(),now() FROM users WHERE username='demo_user' RETURNING id",[username,`${username}@example.test`])).rows[0];
  assert.ok(user);const customer=(await db.query('INSERT INTO customers(user_id,full_name,email,email_verified_at) VALUES($1,$2,$3,now()) RETURNING id',[user.id,username,`${username}@example.test`])).rows[0];
  const sku=`CARTLIVE-${suffix}`,product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) SELECT $1,'Cart session fixture','ACCESSORY',id,100,'ACTIVE' FROM product_categories ORDER BY id LIMIT 1 RETURNING id",[sku])).rows[0];
  await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost) VALUES($1,10,0,0,50)',[product.id]);
  await db.query("INSERT INTO stock_movements(product_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,actor_id) VALUES($1,'PURCHASE_RECEIPT',10,50,'TEST_FIXTURE',$1,$2,$3)",[product.id,`cartlive-open:${randomUUID()}`,user.id]);
  let cookie,csrf;
  if(guest){const r=await fetch(`${base}/carts`);cookie=r.headers.get('set-cookie').split(';')[0];csrf=(await r.json()).csrfToken;}
  else{const r=await fetch(`${base}/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:username,password:'Demo@1234'})});assert.equal(r.status,200);cookie=r.headers.get('set-cookie').split(';')[0];const me=await fetch(`${base}/auth/me`,{headers:{cookie}});assert.equal(me.status,200);csrf=(await me.json()).csrfToken;}
  const request=(path,method='GET',body,key)=>fetch(base+path,{method,headers:{cookie,'content-type':'application/json','x-csrf-token':csrf,...(key?{'idempotency-key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal((await request('/carts/items','POST',{sku,quantity:2})).status,201);
  const cart=(await db.query('SELECT c.id FROM carts c JOIN cart_items i ON i.cart_id=c.id WHERE i.product_id=$1',[product.id])).rows[0].id;
  const state=async()=>({items:(await db.query('SELECT * FROM cart_items WHERE cart_id=$1 ORDER BY id',[cart])).rows,stock:(await db.query('SELECT * FROM inventories WHERE product_id=$1',[product.id])).rows,orders:(await db.query('SELECT * FROM order_items WHERE product_id=$1 ORDER BY id',[product.id])).rows,movements:(await db.query('SELECT * FROM stock_movements WHERE product_id=$1 ORDER BY id',[product.id])).rows});
  return{app,db,request,cart,user,customer,sku,state};
 }catch(e){await app.close();throw e;}
}
async function whileCartLocked(c,start,change){
 const lock=await c.db.acquireClient();let pending;
 try{await lock.query('BEGIN');const pid=(await lock.query('SELECT pg_backend_pid() pid')).rows[0].pid;await lock.query('SELECT id FROM carts WHERE id=$1 FOR UPDATE',[c.cart]);pending=start();let blocked=false;const deadline=Date.now()+15000;
  while(Date.now()<deadline){if((await c.db.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) blocked',[pid])).rows[0].blocked){blocked=true;break;}await new Promise(r=>setTimeout(r,25));}
  assert.equal(blocked,true,'HTTP business request must actually wait for cart row lock');await change(lock);await lock.query('COMMIT');return await pending;
 }finally{await lock.query('ROLLBACK');lock.release();if(pending)await pending;}
}
for(const operation of ['PATCH','DELETE','CHECKOUT'])test(`UC10/11 ${operation} refuses a session revoked during the real cart lock wait`,async()=>{
 const c=await setup();try{const before=await c.state(),quote=operation==='CHECKOUT'?await(await c.request('/orders/quote?fulfillmentMethod=PICKUP')).json():null;
  const response=await whileCartLocked(c,()=>operation==='CHECKOUT'?c.request('/orders','POST',{receiverName:'Cart boundary',receiverPhone:'0900000001',receiverEmail:'cartlive@example.test',fulfillmentMethod:'PICKUP',paymentPreference:'PAY_AT_PICKUP',quoteHash:quote.quoteHash},randomUUID()):c.request(`/carts/items/${c.sku}`,operation,operation==='PATCH'?{quantity:3}:undefined),()=>c.db.query('UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',[c.user.id]));
  assert.equal(response.status,401);assert.deepEqual(await c.state(),before);
 }finally{await c.app.close();}
});
test('UC11 locks the original guest cart identity, not another live row reusing its old capability',async()=>{
 const c=await setup(true);try{const quote=await(await c.request('/orders/quote?fulfillmentMethod=PICKUP')).json(),before=await c.state();
  const response=await whileCartLocked(c,()=>c.request('/orders','POST',{receiverName:'Guest rotation',receiverPhone:'0900000001',receiverEmail:'rotation@example.test',fulfillmentMethod:'PICKUP',paymentPreference:'PAY_AT_PICKUP',quoteHash:quote.quoteHash},randomUUID()),async lock=>{
   const hash=(await lock.query('SELECT guest_token_hash FROM carts WHERE id=$1',[c.cart])).rows[0].guest_token_hash;
   await lock.query('UPDATE carts SET guest_token_hash=$2 WHERE id=$1',[c.cart,require('node:crypto').createHash('sha256').update(randomUUID()).digest('hex')]);
   await lock.query("INSERT INTO carts(guest_token_hash,expires_at) VALUES($1,clock_timestamp()+interval '30 days')",[hash]);
  });assert.equal(response.status,401);assert.deepEqual(await c.state(),before);
 }finally{await c.app.close();}
});
for(const operation of ['PATCH','DELETE','CHECKOUT'])test(`UC10/11 ${operation} refuses natural guest expiry after BEGIN and cart lock wait`,async()=>{
 const c=await setup(true);try{
  await c.db.query("UPDATE carts SET expires_at=clock_timestamp()+interval '8 seconds' WHERE id=$1",[c.cart]);const before=await c.state(),quote=operation==='CHECKOUT'?await(await c.request('/orders/quote?fulfillmentMethod=PICKUP')).json():null;
  const response=await whileCartLocked(c,()=>operation==='CHECKOUT'?c.request('/orders','POST',{receiverName:'Guest boundary',receiverPhone:'0900000001',receiverEmail:'guestlive@example.test',fulfillmentMethod:'PICKUP',paymentPreference:'PAY_AT_PICKUP',quoteHash:quote.quoteHash},randomUUID()):c.request(`/carts/items/${c.sku}`,operation,operation==='PATCH'?{quantity:3}:undefined),async()=>{let expired=false;const deadline=Date.now()+15000;while(Date.now()<deadline){if((await c.db.query('SELECT expires_at<=clock_timestamp() expired FROM carts WHERE id=$1',[c.cart])).rows[0].expired){expired=true;break;}await new Promise(r=>setTimeout(r,40));}assert.equal(expired,true);});
  assert.equal(response.status,401);assert.deepEqual(await c.state(),before);
 }finally{await c.app.close();}
});
