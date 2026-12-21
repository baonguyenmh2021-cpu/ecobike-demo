const {test}=require('node:test'),assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
const {Client}=require('pg');const {retire,SKUS,ACTION}=require('./retire-unpictured-demo.cjs');
const {assertTarget,guard}=require('./extend-neon-demo-catalogue.cjs');
test('isolated retirement blocks images/protected stock, rolls back audit failure and preserves opening with exact replay',async()=>{
 const expected=process.env.DB_NAME||'',config={host:process.env.DB_HOST,port:Number(process.env.DB_PORT||5432),database:expected,user:process.env.DB_USER,password:process.env.DB_PASSWORD};
 assertTarget(config,expected);const c=new Client(config);await c.connect();const ns=randomBytes(6).toString('hex'),opts={testNamespace:ns};
 try{
  await guard(c,expected);await c.query('BEGIN');
  const ids=[];for(const sku of SKUS){const id=(await c.query(`INSERT INTO products(sku,name,product_kind,category_id,list_price,status)
    SELECT $1,'[DEMO] Isolated retirement fixture','ACCESSORY',category_id,100,'ACTIVE' FROM products ORDER BY products.id LIMIT 1 RETURNING id`,[ns+'_'+sku])).rows[0].id;ids.push(id);
   await c.query('INSERT INTO inventories(product_id,quantity_on_hand,average_unit_cost) VALUES($1,4,50)',[id]);
   await c.query("INSERT INTO stock_movements(product_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key) VALUES($1,'OPENING',4,50,'TEST_FIXTURE',$1,$2)",[id,ns+sku]);}
  const before=(await c.query('SELECT * FROM products WHERE id=ANY($1::bigint[]) ORDER BY products.id',[ids])).rows;
  const stock=(await c.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY inventories.product_id',[ids])).rows;
  const ledger=(await c.query('SELECT * FROM stock_movements WHERE product_id=ANY($1::bigint[]) ORDER BY stock_movements.id',[ids])).rows;
  await c.query('SAVEPOINT clean');
  await c.query("INSERT INTO product_images(product_id,image_url,storage_key) VALUES($1,'/assets/products/pk004/01-chinh.jpg',$2)",[ids[0],ns]);
  await assert.rejects(retire(c,config,expected,opts),/IMAGE_OR_BUSINESS_DEPENDENCY/);await c.query('ROLLBACK TO clean');
  await c.query('UPDATE inventories SET reserved_quantity=1 WHERE product_id=$1',[ids[0]]);
  await assert.rejects(retire(c,config,expected,opts),/PROTECTED_INVENTORY/);await c.query('ROLLBACK TO clean');
  const actualQuery=c.query.bind(c),fault=Object.create(c);fault.query=async(sql,...args)=>{if(/INSERT INTO audit_logs/.test(sql))throw Error('TEST_AUDIT_FAILURE');return actualQuery(sql,...args)};
  await assert.rejects(retire(fault,config,expected,opts),/TEST_AUDIT_FAILURE/);await c.query('ROLLBACK TO clean');
  assert.deepEqual((await c.query('SELECT * FROM products WHERE id=ANY($1::bigint[]) ORDER BY products.id',[ids])).rows,before);
  assert.equal((await retire(c,config,expected,opts)).retired,6);assert.equal((await retire(c,config,expected,opts)).replayed,true);
  const after=(await c.query('SELECT * FROM products WHERE id=ANY($1::bigint[]) ORDER BY products.id',[ids])).rows;
  assert.deepEqual(after,before.map(p=>({...p,status:'INACTIVE',version:p.version+1})));
  assert.deepEqual((await c.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY inventories.product_id',[ids])).rows,stock);
  assert.deepEqual((await c.query('SELECT * FROM stock_movements WHERE product_id=ANY($1::bigint[]) ORDER BY stock_movements.id',[ids])).rows,ledger);
  assert.equal((await c.query('SELECT count(*)::int n FROM audit_logs WHERE action=$1 AND after_json::jsonb->>\'operation\'=$2',[ACTION,ns+'_retire-unpictured-demo-20261222-v1'])).rows[0].n,1);
  await c.query('ROLLBACK'); // This entire fixture was never committed.
 }finally{await c.query('ROLLBACK').catch(()=>{});await c.end()}
});
