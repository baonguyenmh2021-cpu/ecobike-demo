const {listenHttp}=require('./listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core'),{AppModule}=require('../../dist/app.module'),{DatabaseService}=require('../../dist/database/database.service'),{configureHttpApp}=require('../../dist/common/bootstrap/configure-http-app');
async function setup(){
 assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));for(const key of ['INVENTORY_ALERT_WORKER_ENABLED','PRICING_WORKER_ENABLED','HOLD_SWEEP_ENABLED'])assert.notEqual(process.env[key],'true');
 // Test-only signing key enables the real customer cancellation-token flow; no auth bypass.
 process.env.OTP_SECRET='test-only-stock-count-action-secret-of-32-characters';
 const app=await NestFactory.create(AppModule,{logger:false,abortOnError:false});configureHttpApp(app);await listenHttp(app);try{const db=app.get(DatabaseService);assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
 const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`,actors={};for(const name of ['warehouse','manager','user','owner','accountant']){const r=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:'demo_'+name,password:'Demo@1234'})});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];actors[name]={cookie,...await(await fetch(base+'/auth/me',{headers:{cookie}})).json()};}
 const request=(path,body,options={})=>{const a=actors[options.actor??'warehouse'];return fetch(base+path,{method:body===undefined?'GET':'POST',headers:{cookie:a.cookie,'content-type':'application/json','idempotency-key':options.key??randomUUID(),'x-csrf-token':options.csrf??a.csrfToken},...(body===undefined?{}:{body:JSON.stringify(body)})})};
 const product=async(kind='ACCESSORY',qty=10)=>{const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id,p=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status,vehicle_type_id) VALUES ($1,'Isolated stock-count fixture',$2::text,$3,100,'ACTIVE',CASE WHEN $2::text='VEHICLE' THEN (SELECT id FROM vehicle_types WHERE code='BICYCLE') ELSE NULL END) RETURNING id::text id,sku",['COUNT-'+randomUUID(),kind,category])).rows[0];await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost) VALUES ($1,$2,1,1,50)',[p.id,qty]);if(kind==='VEHICLE')for(let i=0;i<qty;i++)await db.query("INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost) VALUES ($1,$2,$3,50)",[p.id,'COUNT-F-'+randomUUID(),i===0?'QC_PENDING':'AVAILABLE']);return p;};
 const snapshot=async ids=>{const r=await request('/stock-counts/snapshots',{productIds:ids});assert.equal(r.status,201);return r.json()};
 const input=s=>({snapshotId:s.snapshotId,items:s.stocks.map(p=>({productId:p.productId,expectedInventoryVersion:p.inventoryVersion,countedQty:p.systemQty,frameNumbers:p.units.map(u=>u.frameNumber),reason:''}))});
 const draft=async(s,patch)=>{const body=input(s);if(patch)patch(body);const r=await request('/stock-counts',body);assert.equal(r.status,201);return r.json()};
 const submit=(d,options={},patch={})=>request(`/stock-counts/${d.id}/submit`,{expectedVersion:d.version,reason:'Warehouse submits actual observed count for independent Owner review',...patch},options);
 const unchanged=async ids=>({stock:(await db.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY product_id',[ids])).rows,units:(await db.query('SELECT * FROM vehicle_units WHERE product_id=ANY($1::bigint[]) ORDER BY id',[ids])).rows,movements:(await db.query('SELECT * FROM stock_movements WHERE product_id=ANY($1::bigint[]) ORDER BY id',[ids])).rows});
 return {app,db,base,actors,request,product,snapshot,input,draft,submit,unchanged};}catch(e){await app.close();throw e}
}

module.exports={setup};
