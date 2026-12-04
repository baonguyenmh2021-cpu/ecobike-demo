const {test}=require('node:test'),assert=require('node:assert/strict');
const {inventoryReportQuery:q}=require('../dist/modules/reporting/inventory-report.query');
test('UC53 default month uses Vietnam calendar across UTC month boundary',()=>{
 assert.deepEqual(q({},new Date('2026-11-30T17:00:00Z')),{sku:'',from:'2026-12-01',to:'2027-01-01',page:1,movementPage:1,unitPage:1});
 assert.equal(q({},new Date('2026-11-30T16:59:59Z')).from,'2026-11-01');
});
for(const query of [{from:'2026-02-30'},{from:'2026-12-02',to:'2026-12-01'},
 {from:'2026-12-01',to:'2026-12-01'},{from:'2026-12-01T00:00:00Z'},
 {page:'0'},{page:'1000000'},{page:['1','2']},{movementPage:'1.5'},
 {unitPage:'-1'},{sku:['a','b']},{sku:'a'.repeat(101)},{sku:'bad\u0000sku'},{authorized:'true'}]){
 test('UC53 rejects invalid query '+JSON.stringify(query),()=>assert.throws(()=>q(query),e=>e.getStatus()===400));
}
test('UC53 retains exact literal SKU, leap day and independent page controls',()=>{
 assert.deepEqual(q({sku:"  X_%'  ",from:'2024-02-29',to:'2024-03-01',page:'999999',unitPage:'2',movementPage:'3'}),
 {sku:"X_%'",from:'2024-02-29',to:'2024-03-01',page:999999,unitPage:2,movementPage:3});
});
