const {test}=require('node:test'),assert=require('node:assert/strict');
const {revenueReportQuery:q}=require('../dist/modules/reporting/revenue-report.query');
test('UC52 current month is Vietnam calendar, not UTC; valid channel and independent page',()=>{
 assert.deepEqual(q({},new Date('2026-11-30T17:00:00Z')),{from:'2026-12-01',to:'2027-01-01',page:1,channel:'ALL'});
 assert.deepEqual(q({from:'2024-02-29',to:'2024-03-01',channel:'POS',page:'2'}),{from:'2024-02-29',to:'2024-03-01',channel:'POS',page:2});
});
for(const x of [{channel:'BANK'},{channel:['ONLINE','POS']},{from:'2026-02-30'},{from:'2026-12-01',to:'2026-11-01'},{page:'0'},{page:'1000000'},{from:['2026-11-01']},{authorized:'true'},{sku:'X'}])test('UC52 rejects '+JSON.stringify(x),()=>assert.throws(()=>q(x),e=>e.getStatus()===400));
