'use strict';
// User-requested demo unpublication; preserves every row and original opening.
const fs=require('node:fs'),path=require('node:path');
const {assertTarget,guard}=require('./extend-neon-demo-catalogue.cjs');
const SKUS=['DEMO-XD-01','DEMO-XD-02','DEMO-XE-01','DEMO-XE-02','DEMO-PK-01','DEMO-PK-02'];
const OP='retire-unpictured-demo-20261222-v1';
const ACTION='DEMO_CATALOG_UNPUBLISHED';
function fail(code){throw Error(code)}
async function retire(client,config,expected,{check=false,testNamespace=''}={}){
 assertTarget(config,expected);await guard(client,expected);
 if(testNamespace&&(!expected.startsWith('ecobike_test_codex_')||!/^[a-z0-9]{8,16}$/.test(testNamespace)))fail('UNSAFE_TEST_NAMESPACE');
 const prefix=testNamespace?testNamespace+'_':'';const skus=SKUS.map(s=>prefix+s),op=prefix+OP;
 if(!check)await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['ecobike:'+op]);
 const audit=(await client.query("SELECT user_id,entity_id,before_json,after_json FROM audit_logs WHERE action=$1 AND entity='products' AND after_json::jsonb->>'operation'=$2 ORDER BY audit_logs.id",[ACTION,op])).rows;
 if(audit.length){
  const a=audit[0],proof=a.after_json;
  if(audit.length!==1||a.user_id!==null||a.entity_id!==null||proof?.authority!=='USER_REQUESTED_DEMO_UNPUBLICATION'||
    !Array.isArray(a.before_json)||a.before_json.length!==6||!Array.isArray(proof.products)||proof.products.length!==6||
    new Set(proof.products.map(p=>p.id)).size!==6||proof.products.some((p,i)=>p.sku!==skus[i]||!/^[1-9][0-9]*$/.test(p.id)||p.status!=='INACTIVE'||p.version!==2||
      !a.before_json.some(b=>b&&String(b.id)===p.id&&b.sku===p.sku&&b.status==='ACTIVE'&&b.version===1&&b.name?.startsWith('[DEMO] '))))fail('INVALID_UNPUBLICATION_PROOF');
  return {operation:op,retired:6,replayed:true};
 }
 const products=(await client.query(`SELECT p.* FROM products p WHERE p.sku=ANY($1::text[]) ORDER BY p.id ${check?'':'FOR UPDATE'}`,[skus])).rows;
 if(products.length!==6||products.some(p=>!p.name.startsWith('[DEMO] ')||p.status!=='ACTIVE'||p.version!==1)||
    (!prefix&&products.some(p=>String(p.id)!==String(SKUS.indexOf(p.sku)+1))))fail('DEMO_SOURCE_CHANGED');
 const ids=products.map(p=>p.id);
 const inventory=(await client.query(`SELECT i.* FROM inventories i WHERE product_id=ANY($1::bigint[]) ORDER BY i.product_id ${check?'':'FOR UPDATE'}`,[ids])).rows;
 if(inventory.length!==6||inventory.some(i=>i.reserved_quantity!==0||i.quarantine_quantity!==0))fail('PROTECTED_INVENTORY');
 const blocked=(await client.query(`SELECT
  EXISTS(SELECT 1 FROM product_images WHERE product_id=ANY($1::bigint[])) AS images,
  EXISTS(SELECT 1 FROM order_items WHERE product_id=ANY($1::bigint[])) AS orders,
  EXISTS(SELECT 1 FROM vehicle_units WHERE product_id=ANY($1::bigint[]) AND status<>'AVAILABLE') AS units,
  EXISTS(SELECT 1 FROM approval_requests WHERE ref_id=ANY($1::bigint[]) AND lower(ref_type) IN ('product','products') AND status IN ('SUBMITTED','APPROVED')) AS approvals,
  EXISTS(SELECT 1 FROM product_price_history WHERE product_id=ANY($1::bigint[]) AND applied_at IS NULL) AS schedules`,[ids])).rows[0];
 if(Object.values(blocked).some(Boolean))fail('IMAGE_OR_BUSINESS_DEPENDENCY');
 if(check)return {operation:op,ready:true,retired:0,candidates:skus};
 await client.query("UPDATE products SET status='INACTIVE',version=version+1 WHERE id=ANY($1::bigint[])",[ids]);
 const result=skus.map(sku=>({id:String(products.find(p=>p.sku===sku).id),sku,status:'INACTIVE',version:2}));
 await client.query(`INSERT INTO audit_logs(user_id,action,entity,before_json,after_json) VALUES(NULL,$1,'products',$2::json,$3::json)`,
  [ACTION,JSON.stringify(products),JSON.stringify({operation:op,authority:'USER_REQUESTED_DEMO_UNPUBLICATION',decisionDate:'2026-12-22',
   reason:'User requested removal of unpictured old demo products from storefront; retain stock, serials, opening ledger and all history.',products:result})]);
 return {operation:op,retired:6,replayed:false};
}
async function main(args){
 if(args.length!==3||!['--check','--apply'].includes(args[0])||!/\.env\.release\.private$/.test(args[1])||args[2]!=='--user-requested-unpublish')fail('EXPECTED_UNPUBLICATION_ARGUMENTS');
 const env=require('dotenv').parse(fs.readFileSync(path.resolve(args[1]))),config={connectionString:env.DEMO_DATABASE_URL};
 const connectionString=assertTarget(config,'neondb');const c=new(require('pg').Client)({connectionString,connectionTimeoutMillis:15000,query_timeout:30000});
 try{await c.connect();await c.query(args[0]==='--check'?'BEGIN READ ONLY':'BEGIN');await c.query("SET LOCAL lock_timeout='10s'");
  const result=await retire(c,config,'neondb',{check:args[0]==='--check'});await c.query(args[0]==='--check'?'ROLLBACK':'COMMIT');console.log(JSON.stringify({database:'neondb',...result}));
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{await c.end()}
}
module.exports={retire,SKUS,ACTION};
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(/^[A-Z_]+$/.test(e.message)?e.message:'UNPUBLICATION_FAILED');process.exitCode=1});
