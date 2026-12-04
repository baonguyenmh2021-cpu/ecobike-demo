const {test}=require('node:test'),assert=require('node:assert/strict');
const {listenHttp}=require('./helpers/listen-http.cjs');
test('HTTP test listener selects loopback outside blocked ports and retries only unavailable binds',async()=>{
 const calls=[],ports=[22001,22002,22003],app={async listen(port,host){calls.push([port,host]);if(port===22001)throw Object.assign(new Error('in use'),{code:'EADDRINUSE'});if(port===22002)throw Object.assign(new Error('reserved'),{code:'EACCES'});return 'owned server'}};
 assert.equal(await listenHttp(app,()=>ports.shift()),'owned server');assert.deepEqual(calls,[[22001,'127.0.0.1'],[22002,'127.0.0.1'],[22003,'127.0.0.1']]);
});
test('HTTP test listener refuses unsafe ports and preserves startup errors without retrying or skipping',async()=>{
 let calls=0;await assert.rejects(listenHttp({async listen(){calls++}},()=>6667),RangeError);assert.equal(calls,0);const failure=new Error('application failed');await assert.rejects(listenHttp({async listen(){calls++;throw failure}},()=>22001),e=>e===failure);assert.equal(calls,1);
});
test('HTTP test listener fails after bounded unavailable-port attempts',async()=>{
 let calls=0;const failure=Object.assign(new Error('in use'),{code:'EADDRINUSE'});await assert.rejects(listenHttp({async listen(){calls++;throw failure}},()=>22001),e=>e===failure);assert.equal(calls,32);
});
