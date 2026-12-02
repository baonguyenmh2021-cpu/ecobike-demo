require('reflect-metadata');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {InventoryAlertWorker}=require('../dist/modules/inventory/inventory-alert-worker.service');

test('UC29 worker pages bounded batches and retries failed products without skipping them',async()=>{
  const cursors=[],seen=[];let fail=true;
  const db={query:async(sql,[cursor])=>{
    cursors.push(cursor);
    return {rows:cursor==='0'?Array.from({length:100},(_,n)=>({id:String(n+1)})):[{id:'101'}]};
  }};
  const client={query:async()=>({rows:[]})},tx={run:work=>work(client)};
  const notices={sync:async(_client,id)=>{if(id==='101'&&fail){fail=false;throw Error('temporary lock failure');}seen.push(id);}};
  const worker=new InventoryAlertWorker(db,tx,notices);
  assert.equal(await worker.scanBatch(),true);
  await assert.rejects(worker.scanBatch(),/temporary lock failure/);
  assert.equal(await worker.scanBatch(),false);
  assert.deepEqual(cursors,['0','100','100']);assert.equal(seen.length,101);assert.equal(new Set(seen).size,101);
  await worker.scanBatch();assert.equal(cursors[3],'0');await worker.onModuleDestroy();
});

test('UC29 opt-in scheduler waits for its in-flight scan on shutdown',async()=>{
  const previous=process.env.INVENTORY_ALERT_WORKER_ENABLED;
  let finish,started;const began=new Promise(resolve=>{started=resolve;});
  const pending=new Promise(resolve=>{finish=resolve;});let calls=0;
  const worker=new InventoryAlertWorker({query:async()=>{calls++;started();await pending;return {rows:[]};}},null,null);
  try{
    process.env.INVENTORY_ALERT_WORKER_ENABLED='true';worker.onApplicationBootstrap();
    // The production timer is unref'ed. This test deadline keeps the process alive and fails rather than hanging.
    let timeout;await Promise.race([began,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Worker did not start')),2000);})]).finally(()=>clearTimeout(timeout));
    let stopped=false;const stopping=worker.onModuleDestroy().then(()=>{stopped=true;});
    await new Promise(resolve=>setImmediate(resolve));assert.equal(stopped,false);
    finish();await stopping;assert.equal(stopped,true);assert.equal(calls,1);
  }finally{
    finish();await worker.onModuleDestroy();
    if(previous===undefined)delete process.env.INVENTORY_ALERT_WORKER_ENABLED;else process.env.INVENTORY_ALERT_WORKER_ENABLED=previous;
  }
});
