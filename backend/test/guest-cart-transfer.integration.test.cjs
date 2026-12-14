const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict'),{test}=require('node:test'),{randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core'),{AppModule}=require('../dist/app.module'),{DatabaseService}=require('../dist/database/database.service'),{TransactionService}=require('../dist/database/transaction.service'),{configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');
async function setup(){
 assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED,'true');
 const app=await NestFactory.create(AppModule,{logger:false,abortOnError:false});configureHttpApp(app);await listenHttp(app);
 try{const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`,actors={};
  for(const name of ['a','b']){const username=`gt_${name}_${randomUUID().replaceAll('-','')}`,id=(await db.query("INSERT INTO users(username,email,password_hash,role_id,status,verified_at,email_verified_at) SELECT $1,$2,password_hash,role_id,'ACTIVE',now(),now() FROM users WHERE username='demo_user' RETURNING id",[username,`${username}@example.test`])).rows[0].id;const customer=(await db.query('INSERT INTO customers(user_id,full_name,email) VALUES($1,$2,$3) RETURNING id',[id,'Isolated cart transfer customer',`${username}@example.test`])).rows[0].id;
   const login=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:username,password:'Demo@1234'})});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0],session=await(await fetch(base+'/auth/me',{headers:{cookie}})).json();actors[name]={id,customer,cookie,csrf:session.csrfToken};}
  const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id,products=[];
  for(let i=0;i<3;i++){const sku=`GT-${randomUUID()}`,id=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES($1,'Isolated transfer accessory','ACCESSORY',$2,100,'ACTIVE') RETURNING id",[sku,category])).rows[0].id;await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost) VALUES($1,10,0,0,50)',[id]);await db.query("INSERT INTO stock_movements(product_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,actor_id) VALUES($1,'PURCHASE_RECEIPT',10,50,'TEST_FIXTURE',$1,$2,$3)",[id,`gt-open:${randomUUID()}`,actors.a.id]);products.push({id,sku});}
  const opened=await fetch(base+'/carts'),guestCookie=opened.headers.get('set-cookie').split(';')[0],guestCsrf=(await opened.json()).csrfToken;
  for(let i=0;i<3;i++)assert.equal((await fetch(base+'/carts/items',{method:'POST',headers:{cookie:guestCookie,'content-type':'application/json','x-csrf-token':guestCsrf},body:JSON.stringify({sku:products[i].sku,quantity:i+2})})).status,201);
  const account=await fetch(base+'/carts',{headers:{cookie:actors.a.cookie}});assert.equal(account.status,200);assert.equal((await fetch(base+'/carts/items',{method:'POST',headers:{cookie:actors.a.cookie,'content-type':'application/json','x-csrf-token':actors.a.csrf},body:JSON.stringify({sku:products[0].sku,quantity:4})})).status,201);
  const request=(body,opts={})=>{const actor=actors[opts.actor??'a'],cookie=opts.cookie??`${actor.cookie}; ${guestCookie}`;return fetch(base+'/carts/guest-transfer',{method:body===undefined?'GET':'POST',headers:{cookie,'content-type':'application/json','x-csrf-token':opts.csrf??actor.csrf,'idempotency-key':opts.key??randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});};
  const read=async(opts)=>{const r=await request(undefined,opts);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/private, no-store/);return r.json();};
  const input=s=>({expectedSnapshot:s.snapshot,lines:[{sku:products[0].sku,quantity:5},{sku:products[1].sku,quantity:3}]});
  const stored=async()=>({items:(await db.query('SELECT * FROM cart_items WHERE product_id=ANY($1::bigint[]) ORDER BY id',[products.map(p=>p.id)])).rows,stock:(await db.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY product_id',[products.map(p=>p.id)])).rows});
  const guestId=(await db.query('SELECT cart_id FROM cart_items WHERE product_id=$1 AND cart_id IN(SELECT id FROM carts WHERE guest_token_hash IS NOT NULL)',[products[0].id])).rows[0].cart_id;
  return {app,db,base,actors,products,guestCookie,guestId,request,read,input,stored};
 }catch(e){await app.close();throw e;}
}
test('UC10 explicit transfer previews without writes and applies final quantities without adding or reserving stock; unselected guest lines remain',async()=>{
 const c=await setup();try{const before=await c.stored(),counts=(await c.db.query('SELECT count(*) n FROM carts')).rows[0].n,preview=await c.read();assert.equal(preview.accountUserId,c.actors.a.id);assert.equal(preview.items.find(i=>i.sku===c.products[0].sku).guestQuantity,2);assert.equal(preview.items.find(i=>i.sku===c.products[0].sku).accountQuantity,4);assert.equal((await c.db.query('SELECT count(*) n FROM carts')).rows[0].n,counts);assert.deepEqual(await c.stored(),before);
  const body=c.input(preview),key=randomUUID(),r=await c.request(body,{key});assert.equal(r.status,201);assert.equal((await r.json()).transferred,2);const next=await c.read();assert.deepEqual(next.items.map(i=>i.sku),[c.products[2].sku]);
  const account=(await c.db.query('SELECT i.product_id::text product,i.quantity FROM cart_items i JOIN carts c ON c.id=i.cart_id WHERE c.customer_id=$1 ORDER BY i.product_id',[c.actors.a.customer])).rows;assert.deepEqual(account,[{product:c.products[0].id,quantity:5},{product:c.products[1].id,quantity:3}]);assert.deepEqual((await c.stored()).stock,before.stock);
  const replay=await c.request({...body,lines:[...body.lines].reverse()},{key});assert.equal(replay.status,201);assert.equal((await replay.json()).transferred,2);assert.equal((await c.request({...body,lines:[{...body.lines[0],quantity:6}]},{key})).status,409);
  assert.equal(Number((await c.db.query("SELECT count(*) n FROM audit_logs WHERE action='CART_TRANSFERRED' AND user_id=$1",[c.actors.a.id])).rows[0].n),1);
 }finally{await c.app.close();}
});
test('UC10 transfer requires live account, both cookies, CSRF and strict server-bound source; another customer cannot replay or choose account-only lines',async()=>{
 const c=await setup();try{const s=await c.read(),body=c.input(s),before=await c.stored();assert.equal((await fetch(c.base+'/carts/guest-transfer',{headers:{cookie:c.guestCookie}})).status,401);assert.equal((await c.request(body,{csrf:'bad'})).status,403);assert.equal((await c.request(body,{actor:'b'})).status,409);
  for(const patch of [{customerId:c.actors.b.customer},{guestToken:'fake'},{expectedSnapshot:null},{lines:[null]},{lines:[{}]},{lines:[{sku:c.products[0].sku,quantity:'1'}]},{lines:[{sku:c.products[0].sku,quantity:0}]},{lines:[{sku:c.products[0].sku,quantity:101}]},{lines:[body.lines[0],body.lines[0]]},{lines:[]},{lines:[{sku:'FAKE',quantity:1,price:1}]}])assert.equal((await c.request({...body,...patch})).status,400);
  assert.equal((await c.request(body,{key:'bad'})).status,400);assert.equal((await c.request({...body,lines:[{sku:'UNKNOWN-SKU',quantity:1}]})).status,409);assert.equal((await c.read({cookie:c.actors.a.cookie})).available,false);assert.equal((await c.request(body,{cookie:c.actors.a.cookie})).status,409);assert.deepEqual(await c.stored(),before);
  const key=randomUUID();assert.equal((await c.request(body,{key})).status,201);assert.equal((await c.request(body,{key,actor:'b'})).status,409);
  await c.db.query("UPDATE auth_sessions SET session_scope='PASSWORD_CHANGE_ONLY' WHERE user_id=$1 AND revoked_at IS NULL",[c.actors.a.id]);assert.equal((await c.request(body,{key})).status,403);
  await c.db.query('UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',[c.actors.a.id]);assert.equal((await c.request(body,{key})).status,401);
 }finally{await c.app.close();}
});
test('UC10 transfer blocks expired guest, current account drift, price/availability/status changes and never applies a valid line partially',async()=>{
 const c=await setup();try{const s=await c.read(),body=c.input(s),before=await c.stored();await c.db.query("UPDATE products SET status='INACTIVE' WHERE id=$1",[c.products[1].id]);assert.equal((await c.request(body)).status,409);const current=await c.read();assert.equal((await c.request({...body,expectedSnapshot:current.snapshot})).status,409);assert.deepEqual(await c.stored(),before);
  await c.db.query("UPDATE carts SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[c.guestId]);assert.equal((await c.read()).available,false);assert.equal((await c.request(body)).status,409);assert.deepEqual(await c.stored(),before);
 }finally{await c.app.close();}
});
test('UC10 transfer first-account preview does not create a cart and its reviewed snapshot remains valid on atomic target creation',async()=>{
 const c=await setup();try{assert.equal((await c.db.query('SELECT count(*)::int n FROM carts WHERE customer_id=$1',[c.actors.b.customer])).rows[0].n,0);const s=await c.read({actor:'b'});assert.ok(s.items.every(i=>i.accountQuantity===0));assert.equal((await c.db.query('SELECT count(*)::int n FROM carts WHERE customer_id=$1',[c.actors.b.customer])).rows[0].n,0);assert.equal((await c.request(c.input(s),{actor:'b'})).status,201);
 }finally{await c.app.close();}
});
test('UC10 concurrent matching keys replay once and competing different-key transfers cannot duplicate or overwrite the reviewed source',async()=>{
 const c=await setup();try{const body=c.input(await c.read()),key=randomUUID(),responses=await Promise.all([c.request(body,{key}),c.request(body,{key})]);assert.deepEqual(responses.map(r=>r.status),[201,201]);assert.deepEqual(await responses[0].json(),await responses[1].json());assert.equal(Number((await c.db.query("SELECT count(*) n FROM audit_logs WHERE action='CART_TRANSFERRED' AND user_id=$1",[c.actors.a.id])).rows[0].n),1);
  const next=await c.read(),rest={expectedSnapshot:next.snapshot,lines:[{sku:c.products[2].sku,quantity:2}]},results=await Promise.all([c.request(rest),c.request(rest)]);assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
 }finally{await c.app.close();}
});
test('UC10 failed immutable transfer audit rolls both working carts back and permits the same reviewed key once',async()=>{
 const c=await setup();try{const body=c.input(await c.read()),before=await c.stored(),tx=c.app.get(TransactionService),run=tx.run.bind(tx),key=randomUUID();let wrote=false;tx.run=work=>run(async client=>{const q=client.query.bind(client);client.query=async(...args)=>{if(String(args[0]).includes("INSERT INTO audit_logs")&&String(args[0]).includes("'CART_TRANSFERRED'")){wrote=true;throw Error('Injected cart transfer audit failure');}return q(...args);};try{return await work(client);}finally{client.query=q;}});
  try{assert.equal((await c.request(body,{key})).status,500);}finally{tx.run=run;}assert.equal(wrote,true);assert.deepEqual(await c.stored(),before);assert.equal((await c.request(body,{key})).status,201);
 }finally{await c.app.close();}
});
test('UC10 transfer waits on the actual guest cart lock and rechecks rotated ownership before moving any line',async()=>{
 const c=await setup();try{const body=c.input(await c.read()),before=await c.stored(),lock=await c.db.acquireClient();let waiting;
  try{await lock.query('BEGIN');const pid=(await lock.query('SELECT pg_backend_pid() pid')).rows[0].pid;await lock.query('SELECT id FROM carts WHERE id=$1 FOR UPDATE',[c.guestId]);waiting=c.request(body);let observed=false;const until=Date.now()+10000;
   while(Date.now()<until){if((await c.db.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) blocked',[pid])).rows[0].blocked){observed=true;break;}await new Promise(r=>setTimeout(r,20));}assert.equal(observed,true,'Actual HTTP transfer must wait for the native guest row lock');
   await lock.query('UPDATE carts SET guest_token_hash=$2 WHERE id=$1',[c.guestId,require('node:crypto').createHash('sha256').update(randomUUID()).digest('hex')]);await lock.query('COMMIT');assert.equal((await waiting).status,409);
  }finally{await lock.query('ROLLBACK');lock.release();if(waiting)await waiting;}
  assert.deepEqual(await c.stored(),before);assert.equal((await c.read()).available,false);assert.equal(Number((await c.db.query("SELECT count(*) n FROM audit_logs WHERE action='CART_TRANSFERRED' AND user_id=$1",[c.actors.a.id])).rows[0].n),0);
 }finally{await c.app.close();}
});
test('UC10 price/account/availability drift requires a new reviewed source and an insufficient current quantity still cannot transfer',async()=>{
 const c=await setup();try{const original=c.input(await c.read());await c.db.query('UPDATE products SET list_price=101 WHERE id=$1',[c.products[0].id]);assert.equal((await c.request(original)).status,409);const changed=await c.read();assert.equal(changed.items.find(i=>i.sku===c.products[0].sku).unitPrice,'101.00');
  // A separate reservation changes only availability, not physical stock.
  await c.db.query('UPDATE inventories SET reserved_quantity=8,version=version+1 WHERE product_id=$1',[c.products[0].id]);assert.equal((await c.request({...original,expectedSnapshot:changed.snapshot})).status,409);const current=await c.read(),before=await c.stored();assert.equal((await c.request({...original,expectedSnapshot:current.snapshot})).status,409);assert.deepEqual(await c.stored(),before);
 }finally{await c.app.close();}
});
test('UC10 natural guest expiry during a real lock wait rejects the whole transfer even without an intervening row update',async()=>{
 const c=await setup();try{await c.db.query("UPDATE carts SET expires_at=clock_timestamp()+interval '10 seconds' WHERE id=$1",[c.guestId]);const body=c.input(await c.read()),before=await c.stored(),lock=await c.db.acquireClient();let waiting;
  try{await lock.query('BEGIN');const pid=(await lock.query('SELECT pg_backend_pid() pid')).rows[0].pid;await lock.query('SELECT id FROM carts WHERE id=$1 FOR UPDATE',[c.guestId]);waiting=c.request(body);let observed=false;const until=Date.now()+20000;
   while(Date.now()<until){if((await c.db.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) blocked',[pid])).rows[0].blocked){observed=true;break;}await new Promise(r=>setTimeout(r,20));}assert.equal(observed,true);
   let expired=false;while(Date.now()<until){if((await c.db.query('SELECT expires_at<=clock_timestamp() expired FROM carts WHERE id=$1',[c.guestId])).rows[0].expired){expired=true;break;}await new Promise(r=>setTimeout(r,50));}assert.equal(expired,true);await lock.query('COMMIT');assert.equal((await waiting).status,409);
  }finally{await lock.query('ROLLBACK');lock.release();if(waiting)await waiting;}
  assert.deepEqual(await c.stored(),before);assert.equal(Number((await c.db.query("SELECT count(*) n FROM audit_logs WHERE action='CART_TRANSFERRED' AND user_id=$1",[c.actors.a.id])).rows[0].n),0);
 }finally{await c.app.close();}
});
