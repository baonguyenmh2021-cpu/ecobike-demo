const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');
const {AppModule}=require('../dist/app.module');
const {DatabaseService}=require('../dist/database/database.service');
const {TransactionService}=require('../dist/database/transaction.service');
const {StockNotificationsService}=require('../dist/modules/notifications/stock-notifications.service');
const {InventoryAlertWorker}=require('../dist/modules/inventory/inventory-alert-worker.service');
const {configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');

async function setup(){
  assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);
  assert.ok(['localhost','127.0.0.1'].includes(process.env.DB_HOST));
  assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED,'true','Disable unscoped background scans in integration tests');
  const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);
  const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
  const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
  const product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Stock notification fixture','ACCESSORY',$2,100,'ACTIVE') RETURNING id",[`UC29-${randomUUID()}`,category])).rows[0].id;
  const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  async function login(identifier){const response=await fetch(`${base}/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier,password:'Demo@1234'})});assert.equal(response.status,200);return response.headers.get('set-cookie').split(';')[0];}
  return {app,db,product,base,login,tx:app.get(TransactionService),notices:app.get(StockNotificationsService)};
}

test('UC29 stock episodes deduplicate concurrent scans, resolve, reopen, invalidate and roll back atomically',async()=>{
  const {app,db,product,base,login,tx,notices}=await setup();
  const rows=async()=>(await db.query("SELECT * FROM notifications WHERE channel='INVENTORY' AND recipient=$1 ORDER BY id",[product])).rows;
  const sync=()=>tx.run(client=>notices.sync(client,product));
  try{
    await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,10,4,3,5)',[product]);
    const purchaseCount=(await db.query('SELECT count(*) FROM purchase_orders')).rows[0].count;
    await Promise.all(Array.from({length:8},sync));
    let episodes=await rows();assert.equal(episodes.length,1);assert.equal(episodes[0].status,'OPEN');
    const initialBody=episodes[0].body;assert.equal(JSON.parse(initialBody).available,'3');assert.equal(JSON.parse(initialBody).shortfall,'2');
    await db.query('UPDATE inventories SET min_quantity=6 WHERE product_id=$1',[product]);await sync();
    assert.equal((await rows())[0].body,initialBody,'Repeated low readings preserve opening snapshot');
    await tx.run(async client=>{await client.query('UPDATE inventories SET reserved_quantity=2,quarantine_quantity=2 WHERE product_id=$1',[product]);await notices.sync(client,product);});
    episodes=await rows();assert.equal(episodes[0].status,'RESOLVED');assert.ok(JSON.parse(episodes[0].body).closedAt);
    await assert.rejects(tx.run(async client=>{await client.query('UPDATE inventories SET reserved_quantity=4 WHERE product_id=$1',[product]);await notices.sync(client,product);throw Error('simulate downstream failure');}),/downstream failure/);
    assert.equal((await rows()).length,1);assert.equal((await db.query('SELECT reserved_quantity FROM inventories WHERE product_id=$1',[product])).rows[0].reserved_quantity,2);
    await tx.run(async client=>{await client.query('UPDATE inventories SET reserved_quantity=4 WHERE product_id=$1',[product]);await notices.sync(client,product);});
    episodes=await rows();assert.equal(episodes.length,2);assert.equal(episodes[1].status,'OPEN');assert.notEqual(episodes[0].event_key,episodes[1].event_key);
    await db.query('DELETE FROM inventories WHERE product_id=$1',[product]);await sync();
    assert.equal((await rows())[1].status,'INVALIDATED','Missing stock is never an ordinary low-stock recovery');
    // Exercise the real paged worker and SQL while restricting the candidate set to this fixture.
    await db.query('INSERT INTO inventories(product_id,quantity_on_hand,min_quantity) VALUES ($1,1,5)',[product]);
    const scopedDatabase={query:(sql,params)=>db.query(`SELECT id FROM products WHERE id>$1 AND id=$2 ORDER BY id LIMIT 100`,[params[0],product])};
    const worker=new InventoryAlertWorker(scopedDatabase,tx,notices);
    assert.equal(await worker.scanBatch(),false);assert.equal(await worker.scanBatch(),false);
    episodes=await rows();assert.equal(episodes.length,3);assert.equal(episodes[2].status,'OPEN');
    await worker.onModuleDestroy();
    assert.equal((await db.query('SELECT count(*) FROM purchase_orders')).rows[0].count,purchaseCount);
    assert.equal((await fetch(`${base}/inventory/alerts/notifications`)).status,401);
    assert.equal((await fetch(`${base}/inventory/alerts/notifications`,{headers:{cookie:await login('demo_user')}})).status,403);
    const cookie=await login('demo_warehouse');
    for(const query of ['page=0','page=1&page=2','status=BAD','extra=1'])assert.equal((await fetch(`${base}/inventory/alerts/notifications?${query}`,{headers:{cookie}})).status,400);
    const before=await rows(),response=await fetch(`${base}/inventory/alerts/notifications?status=OPEN`,{headers:{cookie}});assert.equal(response.status,200);
    const data=await response.json();assert.ok(data.entries.some(row=>row.id===episodes[2].id));
    for(const row of data.entries){assert.equal(row.status,'OPEN');assert.ok(!('recipient' in row));assert.ok(!('event_key' in row));assert.ok(!('body' in row));}
    assert.deepEqual(await rows(),before,'Reading history has no writes');
    assert.equal((await (await fetch(`${base}/inventory/alerts/notifications?page=999999`,{headers:{cookie}})).json()).entries.length,0);
  }finally{
    assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
    await db.query("DELETE FROM notifications WHERE channel='INVENTORY' AND recipient=$1",[product]);
    await db.query('DELETE FROM inventories WHERE product_id=$1',[product]);await db.query('DELETE FROM products WHERE id=$1',[product]);await app.close();
  }
});

test('UC28 stock issue writes one UC29 notification in its transaction and retry does not duplicate',async()=>{
  const {app,db,product,base,login}=await setup();let order,reservation;
  try{
    await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,min_quantity,average_unit_cost) VALUES ($1,2,1,2,50)',[product]);
    order=(await db.query("INSERT INTO orders(code,channel,status,payment_status,receiver_name,receiver_phone,shipping_address,subtotal,total_amount,placed_at,fulfillment_method) VALUES ($1,'ONLINE','CONFIRMED','UNPAID','Stock test','0900000001','Test address',100,100,now(),'DELIVERY') RETURNING id",[randomUUID()])).rows[0].id;
    const item=(await db.query("INSERT INTO order_items(order_id,product_id,quantity,unit_price,sku_snapshot,name_snapshot) VALUES ($1,$2,1,100,'TEST','Stock test') RETURNING id",[order,product])).rows[0].id;
    reservation=(await db.query("INSERT INTO inventory_reservations(order_item_id,quantity,status,expires_at,operation_key) VALUES ($1,1,'HELD',now()+interval '1 hour',$2) RETURNING id",[item,randomUUID()])).rows[0].id;
    const cookie=await login('demo_warehouse'),session=await (await fetch(`${base}/auth/me`,{headers:{cookie}})).json();
    const issue=()=>fetch(`${base}/inventory/reservations/${reservation}/issue`,{method:'POST',headers:{cookie,'x-csrf-token':session.csrfToken,'content-type':'application/json'},body:'{}'});
    assert.equal((await issue()).status,201);assert.equal((await issue()).status,201);
    const notices=(await db.query("SELECT status,body FROM notifications WHERE channel='INVENTORY' AND recipient=$1",[product])).rows;
    assert.equal(notices.length,1);assert.equal(notices[0].status,'OPEN');assert.equal(JSON.parse(notices[0].body).available,'1');
    assert.equal((await db.query('SELECT quantity_on_hand FROM inventories WHERE product_id=$1',[product])).rows[0].quantity_on_hand,1);
  }finally{
    assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
    await db.query("DELETE FROM notifications WHERE channel='INVENTORY' AND recipient=$1",[product]);
    if(order){await db.query("DELETE FROM stock_movements WHERE source_type='ORDER' AND source_id=$1",[order]);await db.query('DELETE FROM inventory_reservations WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=$1)',[order]);await db.query('DELETE FROM order_items WHERE order_id=$1',[order]);await db.query('DELETE FROM orders WHERE id=$1',[order]);}
    await db.query('DELETE FROM inventories WHERE product_id=$1',[product]);await db.query('DELETE FROM products WHERE id=$1',[product]);await app.close();
  }
});
