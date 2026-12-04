const {test}=require('node:test'),assert=require('node:assert/strict');
const {setup}=require('./helpers/stock-count-fixture.cjs'),{revenueFixture}=require('./helpers/revenue-fixture.cjs');
test('UC52 real report separates immutable sale/return events, placed orders and posted cash',async t=>{
 const c=await setup();try{const f=await revenueFixture(c.db,c.actors.manager.user.id),period=`from=${f.from}&to=${f.to}`;
 const get=async(query=period,actor='manager')=>c.request('/reports/revenue?'+query,undefined,{actor});const before=await f.before();
 await t.test('permission/no-store/private projection and exact stored snapshots, not cash or current product price',async()=>{
  assert.equal((await fetch(c.base+'/reports/revenue')).status,401);for(const actor of ['warehouse','user'])assert.equal((await get(period,actor)).status,403);
  const r=await get();assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);const d=await r.json(),o=d.summary.find(s=>s.channel==='ONLINE'),p=d.summary.find(s=>s.channel==='POS');
  assert.deepEqual([o.sales,o.returns,o.net,o.vat,o.shipping,o.collected,o.refunded,o.placed,o.delivered,o.issues],['90.00','20.00','70.00','7.00','7.00','106.00','22.00',2,1,0]);
  assert.deepEqual([p.sales,p.net,p.collected,p.delivered],['190.00','190.00','0',1]);assert.equal(d.total,5);
  const text=JSON.stringify(d);for(const forbidden of ['Private buyer','receiver','cogs','actual_cost','operation_key','bankReference','fingerprint'])assert.ok(!text.includes(forbidden));
 });
 await t.test('channel filter, return-only period and payment-only period keep date concepts separate',async()=>{
  const online=await(await get(period+'&channel=ONLINE')).json();assert.equal(online.summary.length,1);assert.equal(online.total,4);
  const r=await(await get(`from=${f.instant(5).slice(0,10)}&to=${f.instant(6).slice(0,10)}`)).json(),o=r.summary.find(s=>s.channel==='ONLINE');assert.equal(o.sales,'0');assert.equal(o.net,'-20.00');assert.equal(o.refunded,'0');
  const cash=await(await get(`from=${f.from}&to=${f.instant(2).slice(0,10)}`)).json();assert.equal(cash.summary.find(s=>s.channel==='ONLINE').collected,'106.00');assert.equal(cash.summary.find(s=>s.channel==='ONLINE').net,'0');
 });
 await t.test('invalid/repeated filters fail; empty pages are not invented events; GET preserves source',async()=>{
  for(const q of ['channel=BANK','page=0','from=2026-02-30','channel=ONLINE&channel=POS','authorized=true'])assert.equal((await get(q)).status,400);
  assert.deepEqual((await(await get(period+'&page=999999')).json()).entries,[]);assert.deepEqual(await f.before(),before);
 });
 await t.test('invalid snapshot is excluded and flagged; missing dates never become current-month revenue',async()=>{
  const bad=await f.order('ONLINE',f.instant(7));await c.db.query('UPDATE order_items SET unit_price=1 WHERE order_id=$1',[bad.id]);
  const missing=await f.order('POS',null);const d=await(await get()).json();assert.equal(d.complete,false);assert.equal(d.summary.find(s=>s.channel==='ONLINE').issues,1);assert.equal(d.entries.find(e=>e.type==='SALE'&&e.orderId===bad.id).amount,null);assert.ok(d.timing.sales>0);
  assert.ok(!d.entries.some(e=>e.orderId===missing.id));
 });
 await t.test('Vietnam inclusive start/exclusive end remains exact on UTC and Los Angeles connections',async()=>{
  await f.order('ONLINE',new Date(f.from+'T00:00:00+07:00').toISOString());
  await f.order('ONLINE',new Date(f.to+'T00:00:00+07:00').toISOString());
  const {RevenueReportService}=require('../dist/modules/reporting/revenue-report.service');
  for(const zone of ['UTC','America/Los_Angeles']){
   const s=new RevenueReportService({acquireClient:async()=>{const cl=await c.db.acquireClient();await cl.query("SELECT set_config('TimeZone',$1,false)",[zone]);return cl;}});
   const d=await s.read({from:f.from,to:f.to,channel:'ONLINE',page:1});assert.equal(d.summary[0].sales,'180.00');assert.equal(d.summary[0].net,'160.00');
  }
 });
 await t.test('native event pagination has no overlap and missing cash postings are exposed, never fabricated',async()=>{
  for(let i=0;i<21;i++)await f.order('POS',f.instant(8));
  const a=await(await get(period+'&channel=POS')).json(),b=await(await get(period+'&channel=POS&page=2')).json();assert.equal(a.entries.length,20);assert.equal(b.entries.length,2);assert.ok(a.entries.every(x=>!b.entries.some(y=>x.id===y.id)));assert.ok(BigInt(a.entries.at(-1).id)>BigInt(b.entries[0].id));
  await c.db.query("INSERT INTO payments(order_id,method,amount,status,idempotency_key,paid_at) VALUES ($1,'BANK_TRANSFER',1,'SUCCESS',$2,$3)",[f.pos.id,f.key+'-missing',f.instant(9)]);
  const d=await(await get(period+'&channel=POS')).json();assert.equal(d.posting.payments,1);assert.equal(d.summary[0].collected,'0');assert.equal(d.complete,false);
 });
 await t.test('exact large snapshot money never passes through JS Number; corrupt cash and excess return are diagnosed',async()=>{
  const big=await f.order('POS',f.instant(10),'9007199254740992.10');
  const d=await(await get(period+'&channel=POS')).json();assert.equal(d.entries.find(e=>e.orderId===big.id).amount,'9007199254740982.10');
  await assert.rejects(c.db.query("INSERT INTO cash_transactions(txn_type,amount,txn_date,cash_account,source_type,source_id,operation_key,status,created_by) VALUES ('IN',106,$1,'BANK','PAYMENT',$2,$3,'POSTED',$4)",[f.instant(11),f.online.payment,f.key+'-duplicate',c.actors.manager.user.id]),e=>e.code==='23505'&&e.constraint==='uq_cash_source_type');
  const payment=(await c.db.query("INSERT INTO payments(order_id,method,amount,status,idempotency_key,paid_at) VALUES ($1,'BANK_TRANSFER',2,'SUCCESS',$2,$3) RETURNING id",[f.online.id,f.key+'-mismatch',f.instant(11)])).rows[0].id;
  await c.db.query("INSERT INTO cash_transactions(txn_type,amount,txn_date,cash_account,source_type,source_id,operation_key,status,created_by) VALUES ('IN',1,$1,'BANK','PAYMENT',$2,$3,'POSTED',$4)",[f.instant(11),payment,f.key+'-mismatch',c.actors.manager.user.id]);
  await c.db.query("INSERT INTO return_requests(code,order_id,order_item_id,request_type,requested_qty,approved_qty,status,qc_status,completed_at,net_return_amount,tax_return_amount) VALUES ($1,$2,$3,'RETURN',1,1,'COMPLETED','PASSED',$4,91,0)",[f.key+'-over',f.online.id,f.online.item,f.instant(11)]);
  const orphan=(await c.db.query("SELECT nextval(pg_get_serial_sequence('payments','id')) AS id")).rows[0].id;
  await c.db.query("INSERT INTO cash_transactions(txn_type,amount,txn_date,cash_account,source_type,source_id,operation_key,status,created_by) VALUES ('IN',1,$1,'BANK','PAYMENT',$2,$3,'POSTED',$4)",[f.instant(11),orphan,f.key+'-orphan',c.actors.manager.user.id]);
  const bad=await(await get(period+'&channel=ONLINE')).json();assert.equal(bad.summary[0].returns,'0');assert.equal(bad.summary[0].collected,'106.00');assert.ok(bad.summary[0].issues>=3);assert.equal(bad.complete,false);assert.equal(bad.posting.orphans,1);
  assert.equal(bad.entries.find(e=>e.type==='RETURN').amount,null);
 });
 await t.test('a posted reversal child prevents an original receipt being silently counted as final cash',async()=>{
  const original=(await c.db.query("SELECT id FROM cash_transactions WHERE source_type='PAYMENT' AND source_id=$1 AND txn_type='IN'",[f.online.payment])).rows[0].id;
  await c.db.query("INSERT INTO cash_transactions(txn_type,amount,txn_date,cash_account,source_type,source_id,operation_key,status,created_by,reversal_of_id) VALUES ('OUT',106,$1,'BANK','REVERSAL',$2,$3,'POSTED',$4,$2)",[f.instant(12),original,f.key+'-reversal',c.actors.manager.user.id]);
  const d=await(await get(period+'&channel=ONLINE')).json();assert.equal(d.summary[0].collected,'0');assert.equal(d.complete,false);
  const receipt=d.entries.find(e=>e.type==='CASH_IN'&&e.id===String(original));assert.equal(receipt.valid,false);assert.equal(receipt.amount,null);
 });
 }finally{await c.app.close();}
});
