const {test}=require('node:test'),assert=require('node:assert/strict');
const {provisionalSharedAllocation:a}=require('../dist/modules/reporting/expense-allocation.policy');
for(const [name,amount,online,pos,expected] of [
 ['quarter basis',100n,100n,300n,[25n,75n,0n]],
 ['one cent half-up residual',1n,1n,1n,[1n,0n,0n]],
 ['one third rounds down',1n,1n,2n,[0n,1n,0n]],
 ['two thirds rounds up',1n,2n,1n,[1n,0n,0n]],
 ['ONLINE only',12345n,99n,0n,[12345n,0n,0n]],
 ['POS only',12345n,0n,99n,[0n,12345n,0n]],
 ['zero expense',0n,100n,100n,[0n,0n,0n]],
 ['no SALE leaves unallocated',12345n,0n,0n,[0n,0n,12345n]],
 ['large exact above JS precision',900719925474099999n,1n,1n,[450359962737050000n,450359962737049999n,0n]],
 ['large monthly basis',100n,900719925474099999n,2702159776422299997n,[25n,75n,0n]]
])test('DEC-REPORT-02 '+name,()=>{const r=a(amount,online,pos);assert.deepEqual([r.online,r.pos,r.unallocated],expected);assert.equal(r.online+r.pos+r.unallocated,amount);assert.equal(r.status,online+pos===0n?'UNALLOCATED':'PROVISIONAL');});
for(const args of [[-1n,1n,1n],[1n,-1n,1n],[1n,1n,-1n]])test('DEC-REPORT-02 refuses negative expense/SALE basis '+args,()=>assert.throws(()=>a(...args),RangeError));
