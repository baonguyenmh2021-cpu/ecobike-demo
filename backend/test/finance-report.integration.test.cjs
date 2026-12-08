const {test}=require('node:test'),assert=require('node:assert/strict');
const {setup}=require('./helpers/stock-count-fixture.cjs'),{revenueFixture}=require('./helpers/revenue-fixture.cjs');
test('UC44 existing-schema financial projection honors one snapshot, historical costs, view proof and current debts',async t=>{
 const c=await setup();try{
  const f=await revenueFixture(c.db,c.actors.accountant.user.id,{returnCost:'61.50'}),period=`from=${f.from}&to=${f.to}`;
  const get=(q=period,actor='accountant')=>c.request('/reports/finance?'+q,undefined,{actor});
  const before=await f.before();
  await t.test('Accountant UC44 can read without UC52; Manager/public cannot obtain COGS',async()=>{
   assert.equal(c.actors.accountant.permissions.includes('UC44'),true);assert.equal(c.actors.manager.permissions.includes('UC44'),false);
   assert.equal((await fetch(c.base+'/reports/finance')).status,401);
   for(const actor of ['manager','user','warehouse']){const r=await get(period,actor);assert.equal(r.status,403);assert.ok(!(await r.text()).includes('61.50'));}
   const r=await get();assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
   const d=await r.json(),cost=d.costs.find(x=>x.channel==='ONLINE');
   assert.deepEqual([cost.sold,cost.reversed,cost.net,cost.issues],['123.00','61.50','61.50',0]);
   assert.equal(d.revenue.summary.find(x=>x.channel==='ONLINE').net,'70.00');
   assert.equal(d.expenses.amount, null);
   const hasExpenseStorage = Boolean(
     (await c.db.query("SELECT to_regclass('public.operating_expenses') AS t")).rows[0]?.t,
   );
   assert.equal(d.expenses.storageReady, hasExpenseStorage);
   assert.equal(
     d.expenses.status,
     hasExpenseStorage ? 'OPEN_PERIOD_UNCLOSED' : 'STORAGE_REVIEW_REQUIRED',
   );
   assert.equal(d.operatingProfit.amount, null);
   assert.equal(d.complete, false);
   assert.equal(d.at,d.debts.asOf);assert.equal(d.at,d.revenue.at);assert.equal(d.debts.basis,'CURRENT_BALANCE');assert.equal(d.debts.periodFiltered,false);assert.equal(d.debts.channelFiltered,false);
   const publicRevenue=await(await c.request('/reports/revenue?'+period,undefined,{actor:'manager'})).json();
   assert.ok(!JSON.stringify(publicRevenue).includes('cogs'));assert.ok(!JSON.stringify(publicRevenue).includes('cost'));
   assert.deepEqual(await f.before(),before);
  });
  await t.test('baseline view is reused only when its discount/date/source aggregation matches; no double return',async()=>{
   const view=(await c.db.query("SELECT sum(net_revenue)::text revenue,sum(cogs)::text cost FROM v_revenue_events WHERE order_id=$1 AND event_type='SALE'",[f.online.id])).rows[0];
   assert.equal(view.revenue,'100.00');assert.equal(view.cost,'123.00');
   const d=await(await get()).json();assert.ok(d.viewDiagnostics.mismatchedSales>=1);assert.equal(d.revenue.summary.find(x=>x.channel==='ONLINE').sales,'90.00');
   assert.equal(d.costEntries.find(x=>x.type==='RETURN'&&x.id===f.returned.id).amount,'-61.50');
  });
  await t.test('return-only period reverses stored total once, with different sale date',async()=>{
   const d=await(await get(`from=${f.instant(5).slice(0,10)}&to=${f.instant(6).slice(0,10)}&channel=ONLINE`)).json();
   assert.deepEqual([d.costs[0].sold,d.costs[0].reversed,d.costs[0].net],['0','61.50','-61.50']);
   assert.equal(d.revenue.summary[0].net,'-20.00');assert.equal(d.cash.outflow,'0');
  });
  await t.test('current balances remain identical for historical period/channel; no invented ending debt',async()=>{
   const customer=(await c.db.query('SELECT id FROM customers ORDER BY id LIMIT 1')).rows[0].id;
   const supplier=(await c.db.query('SELECT id FROM suppliers ORDER BY id LIMIT 1')).rows[0].id;
   const old=await(await get()).json();
   await c.db.query("INSERT INTO debts(party_type,customer_id,source_type,source_id,total_amount,paid_amount,status) VALUES ('CUSTOMER',$1,'ORDER',$2,100,20,'PARTIALLY_PAID')",[customer,f.online.id]);
   await c.db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,paid_amount,status) VALUES ('SUPPLIER',$1,'FINANCE_TEST',$2,300,10,'PARTIALLY_PAID')",[supplier,f.online.id]);
   const d=await(await get(period+'&channel=ONLINE')).json(),past=await(await get('from=2000-01-01&to=2000-02-01&channel=POS')).json();
   assert.deepEqual(d.debts.rows,past.debts.rows);assert.equal(d.debts.scope,'STORE');
   const cents=x=>BigInt(x.replace('.',''));
   for(const [party,delta] of [['CUSTOMER',8000n],['SUPPLIER',29000n]]){
    const current=d.debts.rows.find(x=>x.party===party),prior=old.debts.rows.find(x=>x.party===party);
    assert.equal(cents(current.outstanding)-cents(prior?.outstanding??'0.00'),delta);
   }
  });
  await t.test('missing COGS cannot become zero completeness; invalid page/scope rejected',async()=>{
   const missing=await f.order('ONLINE',f.instant(8));await c.db.query('UPDATE order_items SET cogs_amount=NULL WHERE order_id=$1',[missing.id]);
   const d=await(await get()).json(),row=d.costEntries.find(x=>x.type==='SALE'&&x.orderId===missing.id);assert.equal(row.amount,null);assert.equal(row.valid,false);assert.ok(d.costs.find(x=>x.channel==='ONLINE').issues>=1);
   for(const q of ['cashPage=0','costPage=1&costPage=2','channel=BANK','authorized=true','from=2026-02-30'])assert.equal((await get(q)).status,400);
   const empty=await(await get(period+'&cashPage=999999&costPage=999999')).json();assert.deepEqual(empty.cash.entries,[]);assert.deepEqual(empty.costEntries,[]);
  });
  await t.test('compatible view SALE already includes discount; reader never subtracts it a second time',async()=>{
   const p=await f.order('POS',f.instant(10),'100.00',f.instant(2),'10');
   const d=await(await get()).json();assert.equal(d.revenue.entries.find(e=>e.type==='SALE'&&e.orderId===p.id).amount,'90.00');
   const view=(await c.db.query("SELECT net_revenue::text AS net FROM v_revenue_events WHERE order_id=$1 AND event_type='SALE'",[p.id])).rows[0];assert.equal(view.net,'90.00');
  });
  await t.test('view SUM cannot conceal one NULL line or an earlier completed return with missing COGS',async()=>{
   const p=await f.order('ONLINE',f.instant(11));
   await c.db.query('UPDATE order_items SET quantity=1,cogs_amount=61.50 WHERE id=$1',[p.item]);
   await c.db.query('INSERT INTO order_items(order_id,product_id,quantity,unit_price,discount_amount,tax_amount,cogs_amount) SELECT order_id,product_id,1,unit_price,0,0,NULL FROM order_items WHERE id=$1',[p.item]);
   const raw=(await c.db.query("SELECT sum(cogs)::text AS cost FROM v_revenue_events WHERE order_id=$1 AND event_type='SALE'",[p.id])).rows[0];assert.equal(raw.cost,'61.50');
   const d=await(await get()).json();assert.equal(d.costEntries.find(e=>e.type==='SALE'&&e.orderId===p.id).amount,null);
   const original=await f.order('ONLINE',f.instant(14));
   for(const [day,cost] of [[15,null],[16,'61.50']])await c.db.query("INSERT INTO return_requests(code,order_id,order_item_id,request_type,requested_qty,approved_qty,status,qc_status,completed_at,net_return_amount,tax_return_amount,cogs_reversal_amount) VALUES ($1,$2,$3,'RETURN',1,1,'COMPLETED','PASSED',$4,10,1,$5)",[f.key+'-return-'+day,original.id,original.item,f.instant(day),cost]);
   const r=await(await get(`from=${f.instant(16).slice(0,10)}&to=${f.instant(17).slice(0,10)}&channel=ONLINE`)).json();
   assert.equal(r.revenue.summary[0].net,'-10.00');assert.equal(r.costs[0].reversed,'0');assert.equal(r.costs[0].issues,1);assert.equal(r.costEntries[0].amount,null);
  });
  await t.test('independent native-ID cost/cash pages retain correct totals without overlap',async()=>{
   for(let i=0;i<21;i++){await f.order('POS',f.instant(13),'100.00',f.instant(2),'10');await f.cash(f.pos,'IN',f.instant(13),'1.00');}
   const a=await(await get(period+'&channel=POS')).json(),b=await(await get(period+'&channel=POS&costPage=2&cashPage=2')).json();
   assert.equal(a.costEntries.length,20);assert.equal(a.cash.entries.length,20);assert.ok(b.costEntries.length>0);assert.equal(b.cash.entries.length,1);
   assert.ok(a.costEntries.every(x=>!b.costEntries.some(y=>x.type===y.type&&x.id===y.id)));assert.ok(a.cash.entries.every(x=>!b.cash.entries.some(y=>x.id===y.id)));
   assert.ok(BigInt(a.cash.entries.at(-1).id)>BigInt(b.cash.entries[0].id));assert.deepEqual(a.costs,b.costs);assert.equal(a.cash.total,b.cash.total);
  });
  await t.test('composed revenue and COGS keep one snapshot across a concurrent committed sale',async()=>{
   const before=await(await get(period+'&channel=POS')).json();let inserted,acquired=0;
   const {RevenueReportService}=require('../dist/modules/reporting/revenue-report.service'),{FinanceReportService}=require('../dist/modules/reporting/finance-report.service');
   const nested=new RevenueReportService({acquireClient:()=>{throw Error('Nested revenue transaction is forbidden');}});
   const service=new FinanceReportService({acquireClient:async()=>{
    acquired++;const reader=await c.db.acquireClient();return {release:()=>reader.release(),query:async(sql,params)=>{
     const result=await reader.query(sql,params);
     if(sql.includes('AS "mismatchedSales"')&&!inserted){
      const writer=await c.db.acquireClient();try{assert.equal((await writer.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);await writer.query('BEGIN');
       inserted=await f.order('POS',f.instant(21),'100.00',f.instant(2),'10',writer);await writer.query('COMMIT');
      }catch(e){await writer.query('ROLLBACK');throw e;}finally{writer.release();}
     }return result;
    }};
   }},nested);
   const d=await service.read({from:f.from,to:f.to,channel:'POS',page:1,costPage:1,cashPage:1});assert.equal(acquired,1);assert.ok(inserted);
   assert.deepEqual(d.costs,before.costs);assert.deepEqual(d.revenue.summary,before.revenue.summary);assert.ok(!d.costEntries.some(e=>e.orderId===inserted.id));
   const after=await(await get(period+'&channel=POS')).json();assert.equal(BigInt(after.costs[0].sold.replace('.',''))-BigInt(before.costs[0].sold.replace('.','')),12300n);
  });
 }finally{await c.app.close();}
});
