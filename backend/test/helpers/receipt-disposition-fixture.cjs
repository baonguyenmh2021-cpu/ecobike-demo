const {listenHttp}=require('./listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict');const {test}=require('node:test');const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');const {AppModule}=require('../../dist/app.module');const {DatabaseService}=require('../../dist/database/database.service');
const {InventoryReceiptService}=require('../../dist/modules/inventory/inventory-receipt.service');const {configureHttpApp}=require('../../dist/common/bootstrap/configure-http-app');
const cents=value=>{const[w,f='']=value.split('.');return BigInt(w)*100n+BigInt(f.padEnd(2,'0'));};
const money=n=>`${n/100n}.${(n%100n).toString().padStart(2,'0')}`;
async function setup(){
 assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED,'true');
 const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);
 try{const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
  const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`,actors={};
  for(const actor of ['warehouse','manager','owner','user']){const r=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:`demo_${actor}`,password:'Demo@1234'})});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];actors[actor]={cookie,...await(await fetch(base+'/auth/me',{headers:{cookie}})).json()};}
  const send=(path,body,options={})=>{const actor=options.actor??'warehouse';return fetch(base+path,{method:body===undefined?'GET':'POST',headers:{cookie:actors[actor].cookie,'content-type':'application/json','x-csrf-token':options.csrf??actors[actor].csrfToken,'idempotency-key':options.key??randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});};
  const prefix=`RECEIPT-${randomUUID()}`,category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
  const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,$1,'ACTIVE') RETURNING id",[prefix])).rows[0].id;
  const product=async(kind='ACCESSORY',cost='100.00',onHand=10,quarantine=2)=>{
   const row=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,vehicle_type_id,list_price,status) VALUES ($1,'Receipt isolation fixture',$2::text,$3,CASE WHEN $2::text='VEHICLE' THEN (SELECT id FROM vehicle_types ORDER BY id LIMIT 1) ELSE NULL END,500,'ACTIVE') RETURNING id",[randomUUID(),kind,category])).rows[0];
   await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost) VALUES ($1,$2,$3,$4,$5)',[row.id,onHand,onHand?1:0,quarantine,cost]);return row.id;
  };
  const po=async(productId,quantity=8,cost='200.00',status='SENT')=>{
   const row=(await db.query(`INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount,approved_at) VALUES ($1,$2,$3,$4,$5::numeric*$6,now()) RETURNING id,version`,[randomUUID(),supplier,actors.warehouse.user.id,status,cost,quantity])).rows[0];
   const line=(await db.query('INSERT INTO purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_cost) VALUES ($1,$2,$3,$4) RETURNING id',[row.id,productId,quantity,cost])).rows[0];return {...row,lineId:line.id};
  };
  const input=(p,overrides={})=>({purchaseOrderId:p.id,expectedVersion:p.version,lines:[{purchaseOrderItemId:p.lineId,received:5,accepted:3,rejected:1,pending:1,note:'Isolated QC counts confirmed',vehicles:[],...overrides}]});
  const stock=async p=>(await db.query('SELECT * FROM inventories WHERE product_id=$1',[p])).rows[0];
  const count=async id=>(await db.query('SELECT count(*)::int AS n FROM goods_receipts WHERE purchase_order_id=$1',[id])).rows[0].n;
  const snapshot=async id=>(await db.query('SELECT * FROM purchase_orders WHERE id=$1',[id])).rows[0];
  return{app,db,send,product,po,input,stock,count,snapshot,actors,base,supplier};
 }catch(error){await app.close();throw error;}
}

module.exports={setup};
