require('reflect-metadata');const assert=require('node:assert/strict'),{test}=require('node:test');
const {PricingWorker}=require('../dist/modules/pricing/pricing-worker.service'),{PricingService}=require('../dist/modules/pricing/pricing.service');
test('UC55 scheduler is explicitly opt-in and waits for its in-flight application during shutdown',async()=>{
 const prior=process.env.PRICING_WORKER_ENABLED;try{
 process.env.PRICING_WORKER_ENABLED='false';let calls=0;const disabled=new PricingWorker({scanDue:async()=>{calls++;return {more:false,failed:0}}});disabled.onApplicationBootstrap();await disabled.onModuleDestroy();assert.equal(calls,0);
 let entered,release;const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r);process.env.PRICING_WORKER_ENABLED='true';const enabled=new PricingWorker({scanDue:async()=>{calls++;entered();await gate;return {more:false,failed:0}}});enabled.onApplicationBootstrap();
 // Keep the test alive while the production timer is unref'd.
 const keep=setTimeout(()=>{},5000);await started;let stopped=false;const shutdown=enabled.onModuleDestroy().then(()=>stopped=true);await Promise.resolve();assert.equal(stopped,false);release();await shutdown;clearTimeout(keep);assert.equal(stopped,true);assert.equal(calls,1);
 }finally{if(prior===undefined)delete process.env.PRICING_WORKER_ENABLED;else process.env.PRICING_WORKER_ENABLED=prior;}
});
test('UC55 due scan pages past twenty invalid schedules and wraps for retry without starving the next eligible SKU',async()=>{
 const cursors=[],processed=[];const db={query:async(_sql,params)=>{cursors.push(params[0]);return {rows:params[0]==='0'?Array.from({length:20},(_,i)=>({id:String(i+1)})):[{id:'21'}]}}},tx={run:fn=>fn({query:async()=>({rows:[]})})};
 const service=new PricingService(db,tx,{},{});service.activate=async(_c,id)=>{processed.push(id);if(id!=='21')throw Error('Invalid stale package')};
 assert.deepEqual(await service.scanDue(),{scanned:20,applied:0,failed:20,more:true});assert.deepEqual(await service.scanDue(),{scanned:1,applied:1,failed:0,more:false});await service.scanDue();assert.deepEqual(cursors,['0','20','0']);assert.equal(processed.filter(id=>id==='21').length,1);
});
