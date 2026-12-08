const {test}=require('node:test'),assert=require('node:assert/strict');
const {financeReportQuery:q}=require('../dist/modules/reporting/finance-report.query');
test('UC44 uses Vietnam period and independent cash/cost/source pages',()=>{assert.deepEqual(q({page:'2',costPage:'3',cashPage:'4'},new Date('2026-11-30T17:00:00Z')),{from:'2026-12-01',to:'2027-01-01',channel:'ALL',page:2,costPage:3,cashPage:4,expensePage:1});});
for(const x of [{costPage:'0'},{cashPage:'1000000'},{cashPage:['1','2']},{costPage:null},{channel:'SHARED'},{role:'ACCOUNTANT'}])test('UC44 rejects '+JSON.stringify(x),()=>assert.throws(()=>q(x),e=>e.getStatus()===400));
