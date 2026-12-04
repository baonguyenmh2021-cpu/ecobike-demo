const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {NestFactory}=require('@nestjs/core');
const {AppModule}=require('../dist/app.module');
const {DatabaseService}=require('../dist/database/database.service');
const {configureHttpApp}=require('../dist/common/bootstrap/configure-http-app');

test('UC43 cash ledger is read only, guarded, paged and uses half-open Vietnam dates',async()=>{
  assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);
  assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));
  const app=await NestFactory.create(AppModule,{logger:false});configureHttpApp(app);await listenHttp(app);
  const db=app.get(DatabaseService),base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const prefix=`cash-test:${randomUUID()}:`;
  try {
    assert.equal((await db.query('SELECT current_database() name')).rows[0].name,process.env.DB_NAME);
    const actor=(await db.query("SELECT id FROM users WHERE username='demo_accountant'")).rows[0].id;
    const before=(await db.query("SELECT count(*)::int n FROM cash_transactions WHERE txn_date>='2001-01-01T00:00:00+07' AND txn_date<'2001-01-02T00:00:00+07'")).rows[0].n;
    assert.equal(before,0,'Reserved fixture date must be empty');
    await db.query(`INSERT INTO cash_transactions(txn_type,amount,txn_date,cash_account,source_type,source_id,operation_key,status,created_by)
      SELECT 'IN',1,'2001-01-01T00:00:00+07','BANK','TEST',n,$1||n,'POSTED',$2 FROM generate_series(1,21) n`,[prefix,actor]);
    await db.query(`INSERT INTO cash_transactions(txn_type,amount,txn_date,cash_account,source_type,source_id,operation_key,status,created_by) VALUES
      ('OUT',2,'2001-01-01T12:00:00+07','BANK','TEST',22,$1||'22','POSTED',$2),
      ('IN',999,'2001-01-02T00:00:00+07','BANK','TEST',23,$1||'23','POSTED',$2),
      ('IN',50,'2001-01-01T13:00:00+07','CASH','TEST',24,$1||'24','DRAFT',$2)`,[prefix,actor]);
    async function login(identifier){const r=await fetch(`${base}/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier,password:'Demo@1234'})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}
    assert.equal((await fetch(`${base}/cash`)).status,401);
    assert.equal((await fetch(`${base}/cash`,{headers:{cookie:await login('demo_user')}})).status,403);
    const cookie=await login('demo_accountant'),get=q=>fetch(`${base}/cash?${q}`,{headers:{cookie}});
    for(const q of ['page=0','account=OTHER','direction=X','from=2001-02-30','from=0000-01-01','from=2001-01-02&to=2001-01-01','secret=1']) assert.equal((await get(q)).status,400);
    const q='from=2001-01-01&to=2001-01-02';
    const first=await (await get(q)).json();
    assert.equal(first.total,23);assert.equal(first.entries.length,20);
    assert.equal(first.inflow,'21.00');assert.equal(first.outflow,'2.00');assert.equal(first.net,'19.00');
    assert.ok(first.entries.every(row=>!('operation_key' in row)));
    const second=await (await get(q+'&page=2')).json();assert.equal(second.entries.length,3);
    assert.equal(new Set([...first.entries,...second.entries].map(row=>row.id)).size,23);
    const paged=[...first.entries,...second.entries];
    for(let index=1;index<paged.length;index++)if(paged[index-1].occurredAt===paged[index].occurredAt)
      assert.ok(BigInt(paged[index-1].id)>BigInt(paged[index].id),'Equal timestamps must retain numeric ID order across page boundaries');
    const bank=await (await get(q+'&account=BANK&direction=OUT')).json();
    assert.equal(bank.total,1);assert.equal(bank.net,'-2.00');
    assert.equal((await (await get(q+'&page=999')).json()).entries.length,0);
    assert.equal((await db.query("SELECT count(*)::int n FROM cash_transactions WHERE left(operation_key,length($1))=$1",[prefix])).rows[0].n,24);
  } finally {
    if((await db.query('SELECT current_database() name')).rows[0].name===process.env.DB_NAME)
      await db.query('DELETE FROM cash_transactions WHERE left(operation_key,length($1))=$1',[prefix]);
    await app.close();
  }
});
