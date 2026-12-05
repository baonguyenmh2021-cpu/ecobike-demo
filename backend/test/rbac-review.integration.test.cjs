const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,createHash}=require('node:crypto');
const {setup}=require('./helpers/employee-fixture.cjs');
const {RbacReviewService}=require('../dist/modules/rbac/rbac-review.service');
async function fixture(){const c=await setup(),user=await c.user('ADMIN'),admin=await c.login(user);return {...c,adminUser:user,admin,read:actor=>c.request('/admin/rbac',undefined,{actor:actor??admin})};}
async function digest(c){return createHash('sha256').update(JSON.stringify((await c.db.query(`SELECT (SELECT json_agg(r ORDER BY r.id) FROM roles r) AS roles,(SELECT json_agg(p ORDER BY p.id) FROM permissions p) AS permissions,(SELECT json_agg(ri ORDER BY ri.role_id,ri.parent_role_id) FROM role_inheritance ri) AS edges,(SELECT json_agg(rp ORDER BY rp.role_id,rp.permission_id) FROM role_permissions rp) AS grants`)).rows)).digest('hex');}
test('UC61 actual Admin reviews real direct/effective graph privately with native ID order and no graph/audit mutation',async()=>{
 const c=await fixture();try{
  const before=await digest(c),count=(await c.db.query('SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1',[c.adminUser.id])).rows[0].n;
  const response=await c.read();assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/private.*no-store/);const r=await response.json();assert.equal(r.mode,'READ_ONLY');assert.match(r.revision,/^[a-f0-9]{64}$/);assert.ok(Number.isFinite(Date.parse(r.asOf)));assert.deepEqual(r.roles.map(r=>r.id),[...r.roles.map(r=>r.id)].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1));
  for(const role of r.roles){const native=(await c.db.query(`WITH RECURSIVE inherited(role_id) AS (SELECT $1::bigint UNION SELECT ri.parent_role_id FROM role_inheritance ri JOIN inherited i ON i.role_id=ri.role_id) SELECT DISTINCT p.code FROM inherited i JOIN role_permissions rp ON rp.role_id=i.role_id JOIN permissions p ON p.id=rp.permission_id ORDER BY p.code`,[role.id])).rows.map(p=>p.code);assert.deepEqual(role.effectivePermissions.map(p=>p.code).sort(),native);for(const p of role.effectivePermissions)assert.ok(p.sourceRoleIds.length);}
  const text=JSON.stringify(r);for(const key of ['username','password_hash','session_token_hash','email','operationKey'])assert.equal(text.includes('"'+key+'"'),false);assert.equal(await digest(c),before);assert.equal((await c.db.query('SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1',[c.adminUser.id])).rows[0].n,count);assert.equal((await(await c.read()).json()).revision,r.revision);
 }finally{await c.app.close();}
});
test('UC61 reader sees one read-only repeatable snapshot across concurrent graph appends and next read changes revision',async()=>{
 const c=await fixture();try{
  const service=c.app.get(RbacReviewService),original=service.tx.run.bind(service.tx);let appended=false,createdId;
  service.tx.run=work=>original(async client=>{const originalQuery=client.query.bind(client);client.query=async(...args)=>{const result=await originalQuery(...args);if(!appended&&String(args[0]).startsWith('SELECT r.id::text')){assert.equal((await originalQuery('SHOW transaction_read_only')).rows[0].transaction_read_only,'on');assert.equal((await originalQuery('SHOW transaction_isolation')).rows[0].transaction_isolation,'repeatable read');await c.guard();const writer=await c.db.acquireClient();try{await writer.query('BEGIN');assert.equal((await writer.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);await writer.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ecobike:rbac-graph']);createdId=(await writer.query("INSERT INTO roles(code,name) VALUES($1,'Concurrent isolated role') RETURNING id::text AS id",['REVIEW_'+randomUUID().replaceAll('-','')])).rows[0].id;await writer.query('COMMIT');}catch(error){await writer.query('ROLLBACK');throw error;}finally{writer.release();}appended=true;}return result;};try{return await work(client);}finally{client.query=originalQuery;}});
  const first=await(await c.read()).json();service.tx.run=original;const next=await(await c.read()).json();assert.equal(first.roles.some(r=>r.id===createdId),false);assert.equal(next.roles.some(r=>r.id===createdId),true);assert.notEqual(first.revision,next.revision);
 }finally{await c.app.close();}
});
test('UC61 real role/scope/revocation and no mutation endpoints fail closed; client authority parameters are rejected',async()=>{
 const c=await fixture();try{
  for(const actor of [c.actors.manager,c.actors.owner,c.actors.warehouse])assert.equal((await c.read(actor)).status,403);
  const inheritedUser=await c.user(),writer=await c.db.acquireClient();
  try{await c.guard();await writer.query('BEGIN');assert.equal((await writer.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);await writer.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ecobike:rbac-graph']);const role=(await writer.query("INSERT INTO roles(code,name) VALUES($1,'Isolated inherited Admin grants') RETURNING id::text AS id",['REVIEW_'+randomUUID().replaceAll('-','')])).rows[0];await writer.query("INSERT INTO role_inheritance(role_id,parent_role_id) SELECT $1,id FROM roles WHERE code='ADMIN'",[role.id]);await writer.query('UPDATE users SET role_id=$2 WHERE id=$1',[inheritedUser.id,role.id]);await writer.query('COMMIT');}catch(error){await writer.query('ROLLBACK');throw error;}finally{writer.release();}
  const inherited=await c.login(inheritedUser);assert.ok(inherited.permissions.includes('UC61'));assert.equal((await c.read(inherited)).status,403);
  const before=await digest(c);for(const query of ['?authorized=true','?role=1','?q=UC61'])assert.equal((await c.request('/admin/rbac'+query,undefined,{actor:c.admin})).status,400);
  for(const method of ['POST','PATCH','DELETE'])assert.equal((await c.request('/admin/rbac',{}, {actor:c.admin,method})).status,404);
  await c.guard();await c.db.query("UPDATE auth_sessions SET session_scope='PASSWORD_CHANGE_ONLY' WHERE user_id=$1 AND revoked_at IS NULL",[c.adminUser.id]);assert.equal((await c.read()).status,403);
  await c.guard();await c.db.query('UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',[c.adminUser.id]);assert.equal((await c.read()).status,401);assert.equal(await digest(c),before);
 }finally{await c.app.close();}
});
