require('reflect-metadata');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {auditQuery}=require('../dist/modules/audit/audit.query');
test('UC64 defaults to Vietnam calendar month even at UTC month boundary',()=>{
 const q=auditQuery({},new Date('2026-11-30T18:00:00Z'));assert.equal(q.from,'2026-12-01');assert.equal(q.to,'2027-01-01');assert.equal(q.page,1);assert.equal(q.limit,20);
});
test('UC64 exact bigint IDs and real leap days remain strings with strict paging',()=>{
 const q=auditQuery({actor:'9223372036854775807',entity:'users',entityId:'9007199254740993',action:'LOGIN_SUCCESS',from:'2024-02-29',to:'2024-03-01',page:'999999',limit:'100'});assert.equal(q.actor,'9223372036854775807');assert.equal(q.entityId,'9007199254740993');assert.equal(q.limit,100);
});
for(const q of [{authorized:'true'},{page:'0'},{page:'1000000'},{page:['1','2']},{limit:'21'},{limit:'1e2'},{actor:'0'},{actor:'9223372036854775808'},{actor:'01'},{actor:'admin'},{entityId:'1'},{action:'SECRET_OR_UNKNOWN'},{entity:'unknown'},{from:'2023-02-29',to:'2023-03-01'},{from:'2026-12-01'},{from:'2026-12-01',to:'2026-12-01'},{from:'2026-12-03',to:'2026-12-01'},{from:'2026-12-01T00:00:00Z',to:'2026-12-02'},{from:'0000-01-01',to:'0001-01-01'}])test('UC64 rejects unsafe/ambiguous query '+JSON.stringify(q),()=>assert.throws(()=>auditQuery(q)));
