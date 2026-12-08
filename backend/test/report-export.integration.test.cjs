const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{Workbook}=require('exceljs');
const {setup}=require('./helpers/stock-count-fixture.cjs'),{revenueFixture}=require('./helpers/revenue-fixture.cjs');
test('UC45 actual files use guarded PostgreSQL, shared finance source, all pages and role scope without business writes',async t=>{
 const c=await setup();try{
  const f=await revenueFixture(c.db,c.actors.accountant.user.id,{returnCost:'61.50'}),period=`from=${f.from}&to=${f.to}&channel=ONLINE`;
  for(let i=0;i<23;i++)await f.order('ONLINE',f.instant(10),'100.00',f.instant(2),'10');
  const before=await f.before(),get=(format='xlsx',actor='accountant',q=period)=>c.request('/reports/export?format='+format+'&'+q,undefined,{actor});
  await t.test('anonymous and roles outside Accountant cannot export finance',async()=>{
   assert.equal((await fetch(c.base+'/reports/export?format=pdf')).status,401);
   for(const actor of ['manager','warehouse','user']){const r=await get('pdf',actor);assert.equal(r.status,403);assert.ok(!(await r.text()).includes('%PDF'));}
  });
  await t.test('real XLSX matches source sums, includes rows beyond page one and exact unavailable/current-balance metadata',async()=>{
   const source=await(await c.request('/reports/finance?'+period,undefined,{actor:'accountant'})).json(),r=await get();assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/spreadsheetml/);assert.match(r.headers.get('content-disposition'),/attachment; filename="ecobike-finance-/);assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(r.headers.get('x-content-type-options'),'nosniff');
   const buffer=Buffer.from(await r.arrayBuffer()),book=new Workbook();await book.xlsx.load(buffer);
   const meta=book.getWorksheet('Phạm vi'),entries=book.getWorksheet('Sự kiện doanh thu'),cost=book.getWorksheet('Sự kiện giá vốn');
   assert.equal(entries.rowCount-1,source.revenue.total);assert.ok(entries.rowCount>21);assert.equal(cost.rowCount-1,source.costTotal);
   assert.equal(book.getWorksheet('Doanh thu').getCell('D2').value,source.revenue.summary[0].net);assert.equal(book.getWorksheet('Giá vốn').getCell('D2').value,source.costs[0].net);
   const metadata = new Map(
     meta.getRows(2, meta.rowCount - 1).map((r) => [r.getCell(1).value, r.getCell(2).value]),
   );
   assert.match(metadata.get('Công nợ'), /CURRENT_BALANCE.*không lọc/);
   assert.match(
     String(metadata.get('Chi phí vận hành')),
     source.expenses.storageReady ? /^Chưa khả dụng/ : /^Chưa xác định/,
   );
   assert.equal(metadata.get('Lợi nhuận hoạt động'), 'Chưa xác định');
   assert.ok(metadata.get('Snapshot / asOf'));
   const dir=path.resolve('../test-results/uc45-files');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'finance.xlsx'),buffer);
   fs.writeFileSync(path.join(dir,'expected.json'),JSON.stringify({from:f.from,to:f.to,net:source.revenue.summary[0].net,cost:source.costs[0].net,codes:Array.from({length:entries.rowCount-1},(_,i)=>entries.getCell(i+2,3).value)}));
  });
  await t.test('real PDF returns actual bytes and same financial context, no descriptor',async()=>{
   const r=await get('pdf');assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/application\/pdf/);const buffer=Buffer.from(await r.arrayBuffer());assert.equal(buffer.subarray(0,5).toString(),'%PDF-');assert.match(buffer.toString('latin1'),/FontFile2/);fs.writeFileSync(path.resolve('../test-results/uc45-files/finance.pdf'),buffer);
  });
  await t.test('bad formats, repeated filters and pagination rejected; GET preserves business data',async()=>{
   for(const [format,q] of [['csv',period],['pdf',period+'&page=2'],['pdf',period+'&channel=POS'],['xlsx','from=2026-02-30']])assert.equal((await get(format,'accountant',q)).status,400);
   assert.deepEqual(await f.before(),before);
  });
  await t.test('grouped source reader keeps an order without any lines invalid, not zero revenue or zero cost',async()=>{
   const code='EMPTY-'+require('node:crypto').randomUUID();
   const empty=(await c.db.query(`INSERT INTO orders(code,channel,status,payment_status,receiver_name,subtotal,discount_amount,shipping_fee,tax_amount,total_amount,placed_at,fulfillment_method,delivered_at)
    SELECT $1,channel,status,payment_status,receiver_name,subtotal,discount_amount,shipping_fee,tax_amount,total_amount,placed_at,fulfillment_method,$3
    FROM orders WHERE id=$2 RETURNING id::text AS id`,[code,f.online.id,f.instant(20)])).rows[0];
   const d=await(await c.request('/reports/finance?'+period,undefined,{actor:'accountant'})).json();
   const sale=d.revenue.entries.find(x=>x.type==='SALE'&&x.id===empty.id),cost=d.costEntries.find(x=>x.type==='SALE'&&x.id===empty.id);
   assert.equal(sale.valid,false);assert.equal(sale.amount,null);assert.equal(cost.valid,false);assert.equal(cost.amount,null);
  });
 }finally{await c.app.close();}
});
