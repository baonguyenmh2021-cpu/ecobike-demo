const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {setup}=require('./helpers/stock-count-fixture.cjs');
test('UC53 real HTTP/PostgreSQL report boundaries, private projection, pagination and immutable GET',async t=>{
 const c=await setup();try{
  const p=await c.product('ACCESSORY',14),v=await c.product('VEHICLE',3),period='from=2026-11-01&to=2026-12-01';
  await c.db.query('UPDATE inventories SET min_quantity=13 WHERE product_id=$1',[p.id]);
  for(const [qty,at] of [[10,'2026-10-30T00:00:00Z'],[5,'2026-10-31T17:00:00Z'],[-2,'2026-11-30T16:59:59.999Z'],[1,'2026-11-30T17:00:00Z']]){
   await c.db.query("INSERT INTO stock_movements(product_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,occurred_at) VALUES ($1,'TEST_REPORT',$2,50,'TEST_REPORT',$1,$3,$4)",[p.id,qty,'report:'+randomUUID(),at]);
  }
  await c.db.query("INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost) VALUES ($1,$2,'LOST',50),($1,$3,'DELIVERED',50)",[v.id,'LOST-'+randomUUID(),'DELIVERED-'+randomUUID()]);
  const before=await c.unchanged([p.id,v.id]),counts=async()=> (await c.db.query('SELECT (SELECT count(*) FROM audit_logs) audit,(SELECT count(*) FROM debts) debts,(SELECT count(*) FROM cash_transactions) cash,(SELECT count(*) FROM approval_requests) approvals')).rows[0],beforeCounts=await counts();
  const get=path=>c.request('/reports/inventory'+path,undefined,{actor:'manager'});
  await t.test('server enforces permission; public cannot read exact stock or frames',async()=>{
   assert.equal((await fetch(c.base+'/reports/inventory')).status,401);
   for(const actor of ['user','warehouse']){const r=await c.request('/reports/inventory/'+v.id,undefined,{actor});assert.equal(r.status,403);const body=await r.text();assert.ok(!body.includes(v.sku));assert.ok(!body.includes('frame'));}
  });
  await t.test('half-open Vietnam dates and current stock are distinct; all-time ledger matches',async()=>{
   const r=await get('?'+period+'&sku='+p.sku);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
   const data=await r.json();assert.equal(data.total,1);assert.equal(data.timezone,'Asia/Ho_Chi_Minh');const row=data.entries[0];
   assert.deepEqual([row.onHand,row.reserved,row.quarantine,row.available,row.minimum,row.state],[14,1,1,'12',13,'LOW']);
   assert.deepEqual([row.incoming,row.outgoing,row.net,row.ledgerBalance,row.ledgerMatches],['5','2','3','14',true]);
   const detail=await(await get('/'+p.id+'?'+period)).json();assert.equal(detail.movementTotal,2);assert.deepEqual(detail.movements.map(m=>m.quantity),[-2,5]);
   const text=JSON.stringify(detail);for(const privateField of ['unit_cost','actual_cost','operation_key','actor_id','average_unit_cost','password'])assert.ok(!text.includes(privateField));
  });
  await t.test('LOST/delivered serial retained, excluded from physical; no invented opening repair',async()=>{
   const d=await(await get('/'+v.id+'?'+period)).json();assert.equal(d.unitTotal,5);assert.equal(d.units.filter(u=>u.physical).length,3);
   assert.equal(d.units.find(u=>u.status==='LOST').physical,false);assert.equal(d.units.find(u=>u.status==='DELIVERED').physical,false);
   assert.equal(d.entries[0].ledgerMatches,false);assert.equal(d.entries[0].ledgerBalance,'0');
  });
  await t.test('period boundaries are independent of PostgreSQL connection timezone',async()=>{
   const {InventoryReportService}=require('../dist/modules/reporting/inventory-report.service');
   const {inventoryReportQuery}=require('../dist/modules/reporting/inventory-report.query');
   for(const zone of ['UTC','America/Los_Angeles']) {
    const service=new InventoryReportService({acquireClient:async()=>{const cl=await c.db.acquireClient();await cl.query("SELECT set_config('TimeZone',$1,false)",[zone]);return cl;}});
    const d=await service.read(inventoryReportQuery({from:'2026-11-01',to:'2026-12-01'}),p.id);
    assert.deepEqual([d.entries[0].incoming,d.entries[0].outgoing,d.entries[0].net,d.movementTotal],['5','2','3',2]);
   }
  });
  await t.test('native ID page order, literal SKU filtering, empty page and malformed filters',async()=>{
   const a=await(await get('?'+period)).json(),b=await(await get('?'+period+'&page=2')).json();assert.equal(a.entries.length,20);assert.equal(b.entries.length,20);
   assert.ok(a.entries.every(r=>!b.entries.some(s=>s.id===r.id)));assert.ok(BigInt(a.entries.at(-1).id)>BigInt(b.entries[0].id));
   for(const filter of ['sku='+encodeURIComponent("%' OR true --"),'page=999999'])assert.deepEqual((await(await get('?'+period+'&'+filter)).json()).entries,[]);
   for(const filter of ['from=2026-02-30','from=2026-12-02&to=2026-12-01','authorized=true','page=0','page=1&page=2','sku=bad%00sku'])assert.equal((await get('?'+filter)).status,400);
   assert.equal((await get('/9223372036854775807?'+period)).status,404);assert.equal((await get('/9223372036854775808?'+period)).status,400);
   assert.equal((await get('/'+v.id+'?sku=X')).status,400);
  });
  await t.test('GET preserves inventory, serial, movements, audits, approvals and financial rows',async()=>{
   assert.deepEqual(await c.unchanged([p.id,v.id]),before);assert.deepEqual(await counts(),beforeCounts);
  });
  await t.test('one repeatable read snapshot survives an atomic stock/ledger commit between count and page',async()=>{
   const {InventoryReportService}=require('../dist/modules/reporting/inventory-report.service');
   const {inventoryReportQuery}=require('../dist/modules/reporting/inventory-report.query');let wrote=false;
   const service=new InventoryReportService({acquireClient:async()=>{
    const reader=await c.db.acquireClient();return {release:()=>reader.release(),query:async(sql,params)=>{
     const result=await reader.query(sql,params);
     if(sql.includes('count(*) FROM products p')&&!wrote){
      const writer=await c.db.acquireClient();try{await writer.query('BEGIN');
       await writer.query('UPDATE inventories SET quantity_on_hand=quantity_on_hand+1,version=version+1 WHERE product_id=$1',[p.id]);
       await writer.query("INSERT INTO stock_movements(product_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,occurred_at) VALUES ($1,'TEST_REPORT',1,50,'TEST_REPORT',$1,$2,'2026-11-15T00:00:00Z')",[p.id,'report-concurrent:'+randomUUID()]);
       await writer.query('COMMIT');wrote=true;
      }catch(e){await writer.query('ROLLBACK');throw e;}finally{writer.release();}
     }return result;
    }};
   }});
   const d=await service.read(inventoryReportQuery({from:'2026-11-01',to:'2026-12-01'}),p.id);assert.equal(wrote,true);
   assert.deepEqual([d.entries[0].onHand,d.entries[0].ledgerBalance,d.entries[0].incoming,d.movementTotal],[14,'14','5',2]);
   const next=await(await get('/'+p.id+'?'+period)).json();
   assert.deepEqual([next.entries[0].onHand,next.entries[0].ledgerBalance,next.entries[0].incoming,next.movementTotal],[15,'15','6',3]);
  });
 }finally{await c.app.close()}
});
