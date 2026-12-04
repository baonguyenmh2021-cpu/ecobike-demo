const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');
const {AppModule}=require('../dist/app.module');
const {DatabaseService}=require('../dist/database/database.service');
const {configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');

test('UC38 guards read-only invoice search, snapshots, adjustment links and pagination',async()=>{
  assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);
  assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));
  const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);
  const db=app.get(DatabaseService),base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
    const prefix=`INV${randomUUID().replaceAll('-','')}`,orderCode=`ORD${randomUUID().slice(0,8)}`;
    const order=(await db.query("INSERT INTO orders(code,channel,status,payment_status,receiver_name,receiver_phone,subtotal,total_amount,placed_at,fulfillment_method) VALUES ($1,'ONLINE','COMPLETED','PAID','Invoice test buyer','0900000001',100,100,now(),'PICKUP') RETURNING id",[orderCode])).rows[0].id;
    const snapshot=JSON.stringify({kind:'INTERNAL',order:{code:orderCode},operationKey:'private-key',fingerprint:'private-fingerprint'});
    const original=(await db.query("INSERT INTO invoices(code,order_id,invoice_type,total_amount,vat_amount,discount_amount,issued_at,status,snapshot) VALUES ($1,$2,'ORIGINAL',100,5,2,now(),'ISSUED',$3::jsonb) RETURNING id",[prefix+'-0',order,snapshot])).rows[0].id;
    await db.query("INSERT INTO invoices(code,order_id,invoice_type,parent_invoice_id,total_amount,issued_at,status,snapshot) SELECT $1||'-'||n,$2,'ADJUSTMENT',$3,-1,now(),'ISSUED',$4::jsonb FROM generate_series(1,21) n",[prefix,order,original,snapshot]);
    const before=(await db.query('SELECT * FROM invoices WHERE order_id=$1 ORDER BY id',[order])).rows;
    await db.query('UPDATE orders SET code=$2 WHERE id=$1',[order,`LIVE${randomUUID().slice(0,8)}`]);
    async function login(identifier){const r=await fetch(`${base}/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier,password:'Demo@1234'})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}
    const endpoint=`${base}/accounting/invoices`;
    assert.equal((await fetch(endpoint)).status,401);
    const customer=await login('demo_user');
    assert.equal((await fetch(endpoint,{headers:{cookie:customer}})).status,403);
    assert.equal((await fetch(`${endpoint}/${original}`,{headers:{cookie:customer}})).status,403);
    const cookie=await login('demo_accountant'),get=path=>fetch(endpoint+path,{headers:{cookie}});
    for(const q of ['?page=0','?invoiceType=UNKNOWN','?secret=1','?q=a&q=b','?q='+ 'x'.repeat(81)]) assert.equal((await get(q)).status,400);
    assert.equal((await get('/9223372036854775807')).status,404);
    const first=await (await get(`?q=${prefix}`)).json(),second=await (await get(`?q=${prefix}&page=2`)).json();
    assert.equal(first.total,22);assert.equal(first.invoices.length,20);assert.equal(second.invoices.length,2);
    assert.equal(new Set([...first.invoices,...second.invoices].map(row=>row.id)).size,22);
    assert.equal((await (await get(`?q=${prefix}&invoiceType=ADJUSTMENT`)).json()).total,21);
    assert.equal((await (await get(`?q=${orderCode}`)).json()).total,22);
    assert.equal((await (await get(`?q=${prefix}&page=999`)).json()).invoices.length,0);
    const detail=await (await get('/'+original)).json();
    assert.equal(detail.vatAmount,'5.00');assert.equal(detail.discountAmount,'2.00');
    assert.equal(detail.snapshot.operationKey,undefined);assert.equal(detail.snapshot.fingerprint,undefined);
    assert.equal(first.invoices[0].parentInvoiceId,original);
    assert.equal((await fetch(`${base}/staff/invoices`,{method:'POST',headers:{cookie,'content-type':'application/json'},body:'{}'})).status,403);
    assert.deepEqual((await db.query('SELECT * FROM invoices WHERE order_id=$1 ORDER BY id',[order])).rows,before);
  } finally {await app.close();}
});
