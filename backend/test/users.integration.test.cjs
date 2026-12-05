const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,createHash}=require('node:crypto');
const {setup}=require('./helpers/employee-fixture.cjs');
async function fixture(){
 const c=await setup(),admin=await c.user('ADMIN'),actor=await c.login(admin);
 const read=async id=>{const r=await c.request('/admin/users/'+id,undefined,{actor});assert.equal(r.status,200);return r.json();};
 const change=(record,status,options={})=>c.request('/admin/users/'+record.id+'/status',{status,expectedRevision:record.revision,reason:'Security review confirms account status change',...options.body},{actor,...options,method:'PATCH'});
 const secureDigest=async id=>createHash('sha256').update(JSON.stringify({user:(await c.db.query('SELECT to_jsonb(u)-\'status\' AS data FROM users u WHERE id=$1',[id])).rows,profile:(await c.db.query('SELECT * FROM employees WHERE user_id=$1',[id])).rows})).digest('hex');
 return {...c,admin,actor,read,change,secureDigest};
}
test('UC62 actual Admin locks all real sessions, preserves working/profile/credentials, and unlock never resurrects sessions',async()=>{
 const c=await fixture();try{
  const target=await c.create(),session1=await c.login(target.user),session2=await c.login(target.user),before=await c.secureDigest(target.user.id),initial=await c.read(target.user.id),key=randomUUID();
  assert.equal(initial.canLock,true);const r=await c.change(initial,'LOCKED',{key});assert.equal(r.status,200);const result=await r.json();
  assert.equal(result.status,'LOCKED');assert.deepEqual(await(await c.change(initial,'LOCKED',{key})).json(),result);
  assert.equal((await c.change(initial,'LOCKED',{key,body:{reason:'Different intent must conflict'}})).status,409);
  assert.equal(await c.secureDigest(target.user.id),before);
  for(const actor of [session1,session2])assert.equal((await c.request('/auth/me',undefined,{actor})).status,401);
  const login=await fetch(c.base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:target.user.username,password:'Demo@1234'})});assert.equal(login.status,401);
  const locked=await c.read(target.user.id);assert.equal(locked.canUnlock,true);assert.notEqual(locked.revision,initial.revision);
  assert.equal((await c.change(locked,'ACTIVE')).status,200);assert.equal(await c.secureDigest(target.user.id),before);
  for(const actor of [session1,session2])assert.equal((await c.request('/auth/me',undefined,{actor})).status,401);
  const newLogin=await c.login(target.user);assert.ok(newLogin.permissions.length);
  const fresh=await c.read(target.user.id);assert.notEqual(fresh.revision,initial.revision);
  assert.equal((await c.change(initial,'LOCKED')).status,409);
  // A late original-key replay returns its frozen response, never locks again
  // or revokes the new session created after a later valid unlock.
  assert.deepEqual(await(await c.change(initial,'LOCKED',{key})).json(),result);
  assert.equal((await c.read(target.user.id)).status,'ACTIVE');
  assert.equal((await c.request('/auth/me',undefined,{actor:newLogin})).status,200);
  const audit=(await c.db.query("SELECT after_json FROM audit_logs a WHERE a.action='ACCOUNT_STATUS_CHANGED' AND entity_id=$1 ORDER BY a.id",[target.user.id])).rows;assert.equal(audit.length,2);assert.ok(!JSON.stringify(audit).includes('password'));
 }finally{await c.app.close();}
});
test('UC62 login racing a lock cannot leave a live session on the locked account',async()=>{
 const c=await fixture(),target=await c.user(),record=await c.read(target.id),holder=await c.db.acquireClient(),acquire=c.db.acquireClient.bind(c.db);let loginSignal,lockSignal;
 const loginReached=new Promise(r=>loginSignal=r),lockReached=new Promise(r=>lockSignal=r);
 c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(typeof sql==='string'&&sql.includes('FROM users WHERE id = $1 FOR UPDATE')&&String(args[0]?.[0])===target.id)loginSignal();if(typeof sql==='string'&&sql.includes('ORDER BY u.id FOR UPDATE OF u')&&String(args[0]?.[1])===target.id)lockSignal();try{return await query(sql,...args);}catch(e){console.log('UC62 race query diagnostic',{code:e.code,constraint:e.constraint,routine:e.routine,statement:typeof sql==='string'?sql.trim().split(/\s+/)[0]:'query'});throw e;}};client.release=(...args)=>{client.query=query;client.release=release;release(...args);};return client;};
 try{await holder.query('BEGIN');await holder.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[target.id]);
  const login=fetch(c.base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:target.username,password:'Demo@1234'})}),lock=c.change(record,'LOCKED');
  await Promise.all([Promise.race([loginReached,login.then(r=>{throw Error('Login ended before barrier '+r.status);})]),Promise.race([lockReached,lock.then(r=>{throw Error('Change ended before barrier '+r.status);})])]);await holder.query('COMMIT');
  const [signed,changed]=await Promise.all([login,lock]);assert.equal(changed.status,200);assert.ok([200,401].includes(signed.status));
  if(signed.status===200){const cookie=signed.headers.get('set-cookie').split(';')[0];assert.equal((await fetch(c.base+'/auth/me',{headers:{cookie}})).status,401);}
  assert.equal((await c.read(target.id)).status,'LOCKED');assert.equal((await c.db.query('SELECT count(*)::int AS n FROM auth_sessions WHERE user_id=$1 AND revoked_at IS NULL',[target.id])).rows[0].n,0);
 }finally{await holder.query('ROLLBACK');holder.release();c.db.acquireClient=acquire;await c.app.close();}
});
test('UC62 revokes a session created after its transaction BEGIN without violating original timestamp constraints',async()=>{
 const c=await fixture(),target=await c.user(),record=await c.read(target.id),acquire=c.db.acquireClient.bind(c.db);let signal,resume;const reached=new Promise(r=>signal=r),proceed=new Promise(r=>resume=r);
 c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(typeof sql==='string'&&sql.includes('ORDER BY u.id FOR UPDATE OF u')&&String(args[0]?.[1])===target.id){signal((await query('SELECT transaction_timestamp()::text AS started')).rows[0].started);await proceed;}try{return await query(sql,...args);}catch(e){console.log('UC62 post-BEGIN diagnostic',{code:e.code,constraint:e.constraint});throw e;}};client.release=(...args)=>{client.query=query;client.release=release;release(...args);};return client;};
 let pending;try{pending=c.change(record,'LOCKED');const started=await Promise.race([reached,pending.then(r=>{throw Error('Change ended before BEGIN barrier '+r.status);})]);const login=await c.login(target);
  const proof=(await c.db.query('SELECT bool_and(created_at>$2::timestamptz) AS created_after_begin FROM auth_sessions WHERE user_id=$1',[target.id,started])).rows[0];assert.equal(proof.created_after_begin,true);resume();assert.equal((await pending).status,200);assert.equal((await c.request('/auth/me',undefined,{actor:login})).status,401);
  assert.equal((await c.db.query('SELECT bool_and(revoked_at IS NOT NULL AND revoked_at>=created_at) AS valid FROM auth_sessions WHERE user_id=$1',[target.id])).rows[0].valid,true);
 }finally{resume();if(pending)await pending;c.db.acquireClient=acquire;await c.app.close();}
});

test('UC08 password reset revocation also preserves the session timestamp constraint after BEGIN',async()=>{
 const c=await fixture(),target=await c.user(),email='clock_'+randomUUID()+'@example.test';await c.guard();await c.db.query('UPDATE users SET email=$2,email_verified_at=clock_timestamp(),verified_at=clock_timestamp() WHERE id=$1',[target.id,email]);
 assert.equal((await c.request('/auth/request-password-reset',{email})).status,200);
 const notice=(await c.db.query("SELECT body FROM notifications n WHERE n.user_id=$1 AND n.event_key LIKE 'password-reset:%' ORDER BY n.id DESC LIMIT 1",[target.id])).rows[0];
 const code=require('../dist/modules/auth/otp-crypto').notificationText(notice.body).match(/\b\d{6}\b/)[0],acquire=c.db.acquireClient.bind(c.db);let signal,resume;const reached=new Promise(r=>signal=r),proceed=new Promise(r=>resume=r);
 c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(typeof sql==='string'&&sql.includes('FROM users WHERE lower(email)=$1 FOR UPDATE')&&args[0]?.[0]===email){signal((await query('SELECT transaction_timestamp()::text AS started')).rows[0].started);await proceed;}try{return await query(sql,...args);}catch(e){console.log('UC08 post-BEGIN diagnostic',{code:e.code,constraint:e.constraint});throw e;}};client.release=(...args)=>{client.query=query;client.release=release;release(...args);};return client;};
 let pending;try{pending=c.request('/auth/reset-password',{email,code,newPassword:'Reset@12345',confirmPassword:'Reset@12345'});const started=await Promise.race([reached,pending.then(r=>{throw Error('Reset ended before BEGIN barrier '+r.status);})]);const login=await c.login(target);
  assert.equal((await c.db.query('SELECT bool_and(created_at>$2::timestamptz) AS fresh FROM auth_sessions WHERE user_id=$1',[target.id,started])).rows[0].fresh,true);resume();assert.equal((await pending).status,200);assert.equal((await c.request('/auth/me',undefined,{actor:login})).status,401);
  assert.equal((await c.db.query('SELECT bool_and(revoked_at IS NOT NULL AND revoked_at>=created_at) AS valid FROM auth_sessions WHERE user_id=$1',[target.id])).rows[0].valid,true);
 }finally{resume();if(pending)await pending;c.db.acquireClient=acquire;await c.app.close();}
});

test('UC62 strict private reads and real role/CSRF/version/state controls reject privilege flags, self-lock and pending activation',async()=>{
 const c=await fixture();try{
  const target=(await c.create()).user,record=await c.read(target.id),list=await c.request('/admin/users?q='+target.username,undefined,{actor:c.actor});assert.equal(list.status,200);assert.match(list.headers.get('cache-control'),/private.*no-store/);const data=await list.json();assert.equal(data.total,1);assert.equal(data.rows[0].id,target.id);assert.ok(!JSON.stringify(data).includes('password'));
  for(const actor of [c.actors.manager,c.actors.warehouse])assert.equal((await c.request('/admin/users',undefined,{actor})).status,403);
  const myself=await c.read(c.admin.id);assert.equal(myself.canLock,false);assert.equal((await c.change(myself,'LOCKED')).status,409);
  assert.equal((await c.change(record,'LOCKED',{csrf:'wrong'})).status,403);
  for(const body of [{selfTarget:false},{lastAdmin:false},{roleId:'1'},{password:'not-allowed'},{status:'PENDING_VERIFICATION'},{reason:'  '},{reason:'bad\0reason'},{expectedRevision:'1'}])assert.equal((await c.change(record,'LOCKED',{body})).status,400);
  for(const path of ['/admin/users?page=0','/admin/users?q=a&q=b','/admin/users?role=ADMIN','/admin/users/9223372036854775808'])assert.equal((await c.request(path,undefined,{actor:c.actor})).status,400);
  await c.guard();const pending=await c.user('CUSTOMER');await c.db.query("UPDATE users SET status='PENDING_VERIFICATION' WHERE id=$1",[pending.id]);const p=await c.read(pending.id);assert.equal(p.canUnlock,false);assert.equal((await c.change(p,'ACTIVE')).status,409);
  // A new fixture role inherits effective UC62 but is not an actual ADMIN.
  const code='T62_'+randomUUID().replaceAll('-','').slice(0,20),role=(await c.db.query('INSERT INTO roles(code,name,is_abstract) VALUES ($1,$1,false) RETURNING id',[code])).rows[0].id;
  await c.db.query("INSERT INTO role_inheritance(role_id,parent_role_id) SELECT $1,id FROM roles WHERE code='ADMIN'",[role]);const inherited=await c.user(code),actor=await c.login(inherited);assert.ok(actor.permissions.includes('UC62'));assert.equal((await c.request('/admin/users',undefined,{actor})).status,403);assert.equal((await c.change(record,'LOCKED',{actor})).status,403);
 }finally{await c.app.close();}
});
test('UC62 audit failure rolls status and session revocation back atomically, preserving exact retry intent',async()=>{
 const c=await fixture(),target=await c.create(),login=await c.login(target.user),record=await c.read(target.user.id),acquire=c.db.acquireClient.bind(c.db),key=randomUUID();let fail=true;
 c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(fail&&typeof sql==='string'&&sql.includes('INSERT INTO audit_logs')&&sql.includes('ACCOUNT_STATUS_CHANGED')){fail=false;throw Error('Injected UC62 audit failure');}return query(sql,...args);};client.release=(...args)=>{client.query=query;client.release=release;release(...args);};return client;};
 try{assert.equal((await c.change(record,'LOCKED',{key})).status,500);assert.equal((await c.read(target.user.id)).revision,record.revision);assert.equal((await c.request('/auth/me',undefined,{actor:login})).status,200);assert.equal((await c.change(record,'LOCKED',{key})).status,200);assert.equal((await c.request('/auth/me',undefined,{actor:login})).status,401);}
 finally{c.db.acquireClient=acquire;await c.app.close();}
});
test('UC62 competing versions, same-key retries and cross-admin locks serialize without disabling both actors',async()=>{
 const c=await fixture();try{
  const record=await c.read((await c.user()).id),r=await Promise.all([c.change(record,'LOCKED'),c.change(record,'LOCKED')]);assert.deepEqual(r.map(x=>x.status).sort(),[200,409]);
  const locked=await c.read(record.id),key=randomUUID(),same=await Promise.all([c.change(locked,'ACTIVE',{key}),c.change(locked,'ACTIVE',{key})]);assert.deepEqual(same.map(x=>x.status),[200,200]);assert.deepEqual(await same[0].json(),await same[1].json());
  const other=await c.user('ADMIN'),actor=await c.login(other),a=await c.read(c.admin.id),b=await c.read(other.id),cross=await Promise.all([c.change(b,'LOCKED'),c.change(a,'LOCKED',{actor})]);assert.deepEqual(cross.map(x=>x.status).sort(),[200,401]);
  const rows=(await c.db.query('SELECT status FROM users WHERE id=ANY($1::bigint[])',[ [c.admin.id,other.id] ])).rows;assert.deepEqual(rows.map(x=>x.status).sort(),['ACTIVE','LOCKED']);
 }finally{await c.app.close();}
});
test('UC62 rechecks actor session after a real global-lock wait before writing or replaying',async()=>{
 const c=await fixture(),record=await c.read((await c.user()).id),holder=await c.db.acquireClient(),acquire=c.db.acquireClient.bind(c.db);let signal;const reached=new Promise(r=>signal=r);
 c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(typeof sql==='string'&&sql.includes('pg_advisory_xact_lock(')&&args[0]?.[0]==='ecobike:active-admin-accounts')signal();return query(sql,...args);};client.release=(...args)=>{client.query=query;client.release=release;release(...args);};return client;};
 try{await holder.query('BEGIN');await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ecobike:active-admin-accounts']);const pending=c.change(record,'LOCKED');await Promise.race([reached,pending.then(r=>{throw Error('Write ended before barrier '+r.status);})]);assert.ok([200,201,204].includes((await c.request('/auth/logout',{}, {actor:c.actor})).status));await holder.query('COMMIT');assert.equal((await pending).status,401);assert.equal((await c.db.query('SELECT status FROM users WHERE id=$1',[record.id])).rows[0].status,'ACTIVE');}
 finally{await holder.query('ROLLBACK');holder.release();c.db.acquireClient=acquire;await c.app.close();}
});
