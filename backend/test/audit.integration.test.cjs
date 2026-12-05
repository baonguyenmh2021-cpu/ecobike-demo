const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomInt,createHash}=require('node:crypto');
const {setup}=require('./helpers/employee-fixture.cjs');
async function fixture(){
 const c=await setup(),admin=await c.user('ADMIN'),actor=await c.login(admin);
 const read=(q={},options={})=>c.request('/admin/audit-logs?'+new URLSearchParams({from:'4010-01-01',to:'4010-02-01',actor:admin.id,...q}),undefined,{actor,...options});
 const insert=async({id,at='4010-01-01T00:00:00+07',action='ACCOUNT_STATUS_CHANGED',entity='users',entityId=admin.id,payload={},userId=admin.id}={})=>{await c.guard();return(await c.db.query(`INSERT INTO audit_logs(id,user_id,action,entity,entity_id,before_json,after_json,occurred_at)
  VALUES(COALESCE($1::bigint,nextval(pg_get_serial_sequence('audit_logs','id'))),$2,$3,$4,$5,$6::json,$6::json,$7) RETURNING id::text AS id`,[id??null,userId,action,entity,entityId,JSON.stringify(payload),at])).rows[0].id;};
 const digest=async ids=>createHash('sha256').update(JSON.stringify((await c.db.query('SELECT * FROM audit_logs a WHERE a.id=ANY($1::bigint[]) ORDER BY a.id',[ids])).rows)).digest('hex');
 return {...c,admin,actor,read,insert,digest};
}
test('UC64 real Admin reads a private metadata-only snapshot with strict actor/entity/action/Vietnam boundaries and native ID ordering',async()=>{
 const c=await fixture();try{
  const low=(9900000000000000n+BigInt(randomInt(1000000000))).toString(),high=(10000000000000000n+BigInt(randomInt(1000000000))).toString(),secret='secret-'+randomUUID();
  const ids=[await c.insert({id:low,payload:{password_hash:secret,deep:[{csrfToken:secret}],actualCost:secret,operationKey:secret}}),await c.insert({id:high,payload:{session_token:secret}}),await c.insert({at:'4009-12-31T23:59:59.999+07'}),await c.insert({at:'4010-02-01T00:00:00+07'})];
  const before=await c.digest(ids),auditCount=(await c.db.query('SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1',[c.admin.id])).rows[0].n,r=await c.read({action:'ACCOUNT_STATUS_CHANGED',entity:'users',entityId:c.admin.id});assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/private.*no-store/);const result=await r.json();assert.equal(result.total,2);assert.deepEqual(result.rows.map(x=>x.id),[high,low]);assert.equal(result.timeZone,'Asia/Ho_Chi_Minh');assert.equal(result.redaction,'METADATA_ONLY');assert.ok(Number.isFinite(Date.parse(result.asOf)));assert.equal(result.rows[0].occurredAt,'4009-12-31T17:00:00.000Z');
  const text=JSON.stringify(result);assert.equal(text.includes(secret),false);for(const field of ['before_json','after_json','password_hash','csrfToken','actualCost','operationKey',c.admin.username])assert.equal(text.includes(field),false);assert.equal(result.rows[0].payloadHidden,true);assert.equal(result.rows[0].metadataRedacted,false);
  for(const key of ['action','entity']){assert.equal((await c.read({[key]:'not_a_public_name'})).status,400);}
  assert.equal((await(await c.read({entity:'users',entityId:'9223372036854775807'})).json()).total,0);assert.equal(await c.digest(ids),before);assert.equal((await c.db.query('SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1',[c.admin.id])).rows[0].n,auditCount);
 }finally{await c.app.close();}
});
test('UC64 unknown metadata and scalar/nested/large payloads remain preserved and never leak through any response field',async()=>{
 const c=await fixture();try{
  const secret='PRIVATE_'+randomUUID().replaceAll('-','').toUpperCase(),unknown=await c.insert({action:secret,entity:secret,payload:[secret,{password:secret,secret:secret}]}),scalar=await c.insert({payload:secret}),large=await c.insert({payload:{body:secret.repeat(3000)}}),nullActor=await c.insert({at:'4010-01-31T12:00:00+07',userId:null,entity:null,entityId:null,payload:null});const ids=[unknown,scalar,large,nullActor],before=await c.digest(ids);
  const r=await c.read(),data=await r.json();assert.equal(r.status,200);assert.equal(JSON.stringify(data).includes(secret),false);const row=data.rows.find(x=>x.id===unknown);assert.equal(row.action,null);assert.equal(row.entity,null);assert.equal(row.metadataRedacted,true);const all=await(await c.read({actor:''})).json();assert.equal(all.rows.find(x=>x.id===nullActor).actorId,null);assert.equal(await c.digest(ids),before);
 }finally{await c.app.close();}
});
test('UC64 paginates exact totals under one read-only snapshot, retaining rows and immutable source despite concurrent append',async()=>{
 const c=await fixture();try{
  const ids=[];for(let i=0;i<23;i++)ids.push(await c.insert());const before=await c.digest(ids),first=await(await c.read()).json();assert.equal(first.total,23);assert.equal(first.rows.length,20);const second=await(await c.read({page:'2'})).json();assert.equal(second.rows.length,3);assert.equal(new Set([...first.rows,...second.rows].map(x=>x.id)).size,23);
  assert.equal((await(await c.read({page:'999999'})).json()).rows.length,0);assert.equal((await(await c.read({limit:'50'})).json()).rows.length,23);
  const acquire=c.db.acquireClient.bind(c.db);let injected=false;
  c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{const result=await query(sql,...args);if(!injected&&typeof sql==='string'&&sql.includes('count(*)::int AS total FROM audit_logs')){injected=true;assert.equal((await query('SHOW transaction_read_only')).rows[0].transaction_read_only,'on');assert.equal((await query('SHOW transaction_isolation')).rows[0].transaction_isolation,'repeatable read');await c.insert();}return result;};client.release=(...args)=>{client.query=query;client.release=release;release(...args);};return client;};
  try{const stable=await(await c.read({limit:'50'})).json();assert.equal(stable.total,23);assert.equal(stable.rows.length,23);assert.equal(injected,true);}finally{c.db.acquireClient=acquire;}
  assert.equal((await(await c.read({limit:'50'})).json()).total,24);assert.equal(await c.digest(ids),before);
 }finally{await c.app.close();}
});
test('UC64 denies other roles, inherited UC64 and limited/revoked sessions; rejects extra filters and exposes no mutation routes',async()=>{
 const c=await fixture();try{
  for(const actor of [c.actors.manager,c.actors.warehouse,c.actors.owner])assert.equal((await c.read({}, {actor})).status,403);
  await c.guard();const code='A64_'+randomUUID().replaceAll('-','').slice(0,20),role=(await c.db.query('INSERT INTO roles(code,name,is_abstract) VALUES($1,$1,false) RETURNING id',[code])).rows[0].id;await c.db.query("INSERT INTO role_inheritance(role_id,parent_role_id) SELECT $1,id FROM roles WHERE code='ADMIN'",[role]);const inherited=await c.login(await c.user(code));assert.ok(inherited.permissions.includes('UC64'));assert.equal((await c.read({}, {actor:inherited})).status,403);
  const u=await c.user('ADMIN');await c.guard();await c.db.query("UPDATE users SET must_change_password=true,temporary_password_expires_at=clock_timestamp()+interval '1 hour' WHERE id=$1",[u.id]);const limited=await c.login(u);assert.equal(limited.sessionScope,'PASSWORD_CHANGE_ONLY');assert.equal((await c.read({}, {actor:limited})).status,403);
  const id=await c.insert(),before=await c.digest([id]);for(const method of ['POST','PATCH','DELETE'])assert.equal((await c.request('/admin/audit-logs',{}, {actor:c.actor,method})).status,404);assert.equal(await c.digest([id]),before);
  for(const query of ['authorized=true','actor=a','page=0','page=1&page=2','limit=1000','from=2026-02-30&to=2026-03-01'])assert.equal((await c.request('/admin/audit-logs?'+query,undefined,{actor:c.actor})).status,400);
  assert.ok([200,201,204].includes((await c.request('/auth/logout',{}, {actor:c.actor})).status));assert.equal((await c.read()).status,401);
 }finally{await c.app.close();}
});
