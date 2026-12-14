const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {targetUrl,baselineBody}=require('./init-neon-demo.cjs');
const url='postgresql://demo:unit-only@ep-demo-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';
test('Neon bootstrap pins the supplied demo database and certificate verification',()=>{
 const result=new URL(targetUrl(url,'neondb'));
 assert.equal(result.searchParams.get('sslmode'),'verify-full');
 for(const [raw,name] of [[url,'ecobike_db'],[url,'other'],[url,'ecobike_test_codex_example'],[url.replace('.neon.tech','.neon.tech.evil.test'),'neondb'],[url.replace('ep-demo-pooler.ap-southeast-1.aws.neon.tech','localhost'),'neondb'],[url.replace('postgresql:','http:'),'neondb']]) assert.throws(()=>targetUrl(raw,name));
});
test('Reviewed original baseline retains exactly 57 tables and the empty-target guard',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../database/migrations/001_schema.sql'),'utf8');
 const result=baselineBody(sql);
 assert.equal(result.names.length,57);
 assert.match(result.body,/Database public da co bang/);
 assert.doesNotMatch(result.body,/^BEGIN;|^COMMIT;/m);
 for(const bad of [sql.replace('CREATE TABLE roles','CREATE TABLE_DUP roles'),sql+'\nDROP TABLE users;',sql+'\nCOMMIT;']) assert.throws(()=>baselineBody(bad));
});
