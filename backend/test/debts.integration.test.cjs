require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { DatabaseService } = require('../dist/database/database.service');
const { DebtsService } = require('../dist/modules/debts/debts.service');
const { DebtsController } = require('../dist/modules/debts/debts.controller');
const { REQUIRED_PERMISSIONS } = require('../dist/modules/auth/permissions.decorator');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app');

test('UC40/41 PostgreSQL ledger, concurrent retries, precision and overpayment rollback', async () => {
  assert.match(process.env.DB_NAME ?? '', /^ecobike_test_codex_[a-z0-9_]+$/);
  assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));
  assert.deepEqual(Reflect.getMetadata(REQUIRED_PERMISSIONS, DebtsController.prototype.pay), ['UC41']);
  const app = await NestFactory.create(AppModule, {logger:false});
  configureHttpApp(app); await app.listen(0,'127.0.0.1');
  const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  try {
    const db=app.get(DatabaseService), service=app.get(DebtsService);
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
    const actor=(await db.query("SELECT id FROM users WHERE username='demo_accountant'")).rows[0].id;
    const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,'Debt test supplier','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id;
    const purchase=(await db.query("INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount) VALUES ($1,$2,$3,'DRAFT',100.55) RETURNING id",[randomUUID(),supplier,actor])).rows[0].id;
    const debt=(await db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,paid_amount,status,due_at) VALUES ('SUPPLIER',$1,'PURCHASE_ORDER',$2,100.55,0,'OPEN',now()-interval '1 day') RETURNING id",[supplier,purchase])).rows[0].id;
    assert.equal((await fetch(`${base}/debts`)).status,401);
    async function login(identifier) {
      const response=await fetch(`${base}/auth/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier,password:'Demo@1234'})});
      assert.equal(response.status,200);return response.headers.get('set-cookie').split(';')[0];
    }
    const customer=await login('demo_user');
    assert.equal((await fetch(`${base}/debts`,{headers:{cookie:customer}})).status,403);
    assert.equal((await fetch(`${base}/debts/${debt}/payments`,{method:'POST',headers:{cookie:customer,'content-type':'application/json'},body:JSON.stringify({amount:'1',cashAccount:'BANK'})})).status,403);
    const cookie=await login('demo_accountant');
    const session=await (await fetch(`${base}/auth/me`,{headers:{cookie}})).json();
    for(const query of ['page=0','partyType=UNKNOWN','overdue=maybe','unexpected=1']) {
      assert.equal((await fetch(`${base}/debts?${query}`,{headers:{cookie}})).status,400);
    }
    assert.equal((await fetch(`${base}/debts?page=999999`,{headers:{cookie}})).status,200);
    const endpoint=`${base}/debts/${debt}/payments`;
    const post=(body,csrf=session.csrfToken,key=randomUUID())=>fetch(endpoint,{method:'POST',headers:{cookie,'content-type':'application/json','x-csrf-token':csrf,'idempotency-key':key},body:JSON.stringify(body)});
    assert.equal((await post({amount:'1',cashAccount:'BANK'},'wrong')).status,403);
    assert.equal((await post({amount:'1',cashAccount:'BANK'},session.csrfToken,'bad')).status,400);
    for(const amount of ['-1','1.001','NaN']) assert.equal((await post({amount,cashAccount:'BANK'})).status,400);
    assert.ok((await service.list(1,'SUPPLIER',null,true)).debts.some(row=>row.id===debt));
    const key=randomUUID(), input={amount:'40.25',cashAccount:'BANK'};
    const results=await Promise.all([service.pay(debt,input,key,actor),service.pay(debt,input,key,actor)]);
    assert.deepEqual(results.map(row=>row.changed).sort(),[false,true]);
    assert.equal((await db.query('SELECT status FROM debts WHERE id=$1',[debt])).rows[0].status,'PARTIALLY_PAID');
    await db.query('UPDATE debts SET paid_amount=40.26 WHERE id=$1',[debt]);
    await assert.rejects(service.pay(debt,{...input,amount:'1'},randomUUID(),actor),error=>error.status===409);
    await db.query('UPDATE debts SET paid_amount=40.25 WHERE id=$1',[debt]);
    await db.query('UPDATE debts SET source_id=9223372036854775807 WHERE id=$1',[debt]);
    await assert.rejects(service.pay(debt,{...input,amount:'1'},randomUUID(),actor),error=>error.status===409);
    await db.query('UPDATE debts SET source_id=$2 WHERE id=$1',[debt,purchase]);
    const other=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,'Other supplier','ACTIVE') RETURNING id",[randomUUID()])).rows[0].id;
    await db.query('UPDATE debts SET supplier_id=$2 WHERE id=$1',[debt,other]);
    await assert.rejects(service.pay(debt,{...input,amount:'1'},randomUUID(),actor),error=>error.status===409);
    await db.query('UPDATE debts SET supplier_id=$2 WHERE id=$1',[debt,supplier]);
    const cashId=(await db.query('SELECT cash_transaction_id FROM debt_payments WHERE debt_id=$1',[debt])).rows[0].cash_transaction_id;
    await db.query('UPDATE cash_transactions SET amount=40.24 WHERE id=$1',[cashId]);
    await assert.rejects(service.pay(debt,{...input,amount:'1'},randomUUID(),actor),error=>error.status===409);
    await db.query('UPDATE cash_transactions SET amount=40.25 WHERE id=$1',[cashId]);
    await assert.rejects(service.pay(debt,{...input,amount:'40.26'},key,actor),error=>error.status===409);
    await assert.rejects(service.pay(debt,{...input,amount:'60.31'},randomUUID(),actor),error=>error.status===409);
    assert.equal((await db.query('SELECT count(*)::int n FROM debt_payments WHERE debt_id=$1',[debt])).rows[0].n,1);
    const receipt=(await db.query("INSERT INTO goods_receipts(code,purchase_order_id,received_at,qc_status) VALUES ($1,$2,now(),'PASSED') RETURNING id",[randomUUID(),purchase])).rows[0].id;
    await db.query("UPDATE debts SET source_type='GOODS_RECEIPT',source_id=$2 WHERE id=$1",[debt,receipt]);
    assert.equal((await post({...input,amount:'60.30'})).status,201);
    const row=(await db.query('SELECT paid_amount,status FROM debts WHERE id=$1',[debt])).rows[0];
    assert.deepEqual(row,{paid_amount:'100.55',status:'PAID'});
    const cash=(await db.query("SELECT count(*)::int n,sum(c.amount)::text total FROM cash_transactions c JOIN debt_payments p ON p.id=c.source_id AND c.source_type='DEBT_PAYMENT' AND p.cash_transaction_id=c.id WHERE p.debt_id=$1",[debt])).rows[0];
    assert.deepEqual(cash,{n:2,total:'100.55'});
    assert.equal((await db.query("SELECT count(*)::int n FROM audit_logs WHERE entity='debts' AND entity_id=$1 AND action='SUPPLIER_DEBT_PAID'",[debt])).rows[0].n,2);
  } finally {await app.close();}
});
