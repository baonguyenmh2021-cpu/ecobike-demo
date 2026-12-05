const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {setup}=require('./helpers/employee-fixture.cjs');
test('UC46 Manager profile scope preserves accounts, permissions and immutable audit intent',async t=>{
 const c=await setup();try{
  const target=await c.create(),e=target.employee;
  await t.test('private reads/candidates, native pagination, literal filters and role denials',async()=>{
   assert.equal((await fetch(c.base+'/employees')).status,401);
   for(const a of ['user','warehouse','accountant'])assert.equal((await c.request('/employees',undefined,{actor:c.actors[a]})).status,403);
   const r=await c.request('/employees/'+e.id);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);const text=await r.text();for(const key of ['password','email','csrf','operationKey','fingerprint','session_token_hash'])assert.ok(!text.includes(key));
   const users=await(await c.request('/employees/candidates?q='+target.user.username)).json();assert.equal(users.total,0);
   const literal='EMP_%_'+randomUUID(),updated=await c.edit(e,{department:literal});assert.equal(updated.status,200);target.employee=await updated.json();
   const list=await(await c.request('/employees?q='+encodeURIComponent(literal))).json();assert.equal(list.total,1);assert.equal(list.rows[0].id,e.id);
   const empty=await(await c.request('/employees?q='+encodeURIComponent(literal)+'&page=999999')).json();assert.equal(empty.total,1);assert.deepEqual(empty.rows,[]);
   for(const path of ['/employees?page=0','/employees?status=ADMIN','/employees?q=a&q=b','/employees/candidates?role=OWNER','/employees/9223372036854775808'])assert.equal((await c.request(path)).status,400);
   assert.equal((await c.request('/employees/9223372036854775807')).status,404);
  });
  await t.test('create replay is exact, changed intent conflicts and candidates exclude CUSTOMER/abstract identities',async()=>{
   const u=await c.user(),input=c.body(u),key=randomUUID(),first=await c.request('/employees',input,{key});assert.equal(first.status,201);const saved=await first.json();assert.deepEqual(await(await c.request('/employees',input,{key})).json(),saved);
   assert.equal((await c.request('/employees',{...input,department:'Khác'},{key})).status,409);
   assert.equal((await c.request('/employees',input)).status,409);
   assert.equal((await c.db.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='EMPLOYEE_OPERATION' AND entity_id=$1",[saved.id])).rows[0].n,1);
   const customer=await c.user('CUSTOMER');assert.equal((await c.request('/employees',c.body(customer))).status,400);
   const bare=await c.user();const choices=await(await c.request('/employees/candidates?q='+bare.username)).json();assert.equal(choices.rows[0].id,bare.id);assert.ok(!JSON.stringify(choices).includes('password'));
  });
  await t.test('working-status change never changes account/role/password/session and exposes pending Admin coordination',async()=>{
   await c.login(target.user);const before=await c.accountDigest(target.user.id),r=await c.edit(target.employee,{status:'INACTIVE'});assert.equal(r.status,200);target.employee=await r.json();assert.equal(await c.accountDigest(target.user.id),before);
   const detail=await(await c.request('/employees/'+e.id)).json();assert.equal(detail.accountStatus,'ACTIVE');assert.equal(detail.accountLockPending,true);assert.equal(detail.userId,target.user.id);
   const audit=(await c.db.query("SELECT before_json,after_json FROM audit_logs a WHERE action='EMPLOYEE_OPERATION' AND entity_id=$1 ORDER BY a.id DESC LIMIT 1",[e.id])).rows[0];assert.equal(audit.before_json.status,'ACTIVE');assert.equal(audit.after_json.result.status,'INACTIVE');assert.ok(!JSON.stringify(audit).includes('password'));
  });
  await t.test('validation/CSRF/version conflicts never overwrite profile or change role',async()=>{
   assert.equal((await c.edit(target.employee,{}, {csrf:'invalid'})).status,403);
   for(const patch of [{roleId:'1'},{userId:c.actors.owner.user.id},{status:'ADMIN'},{reason:'   '},{department:'bad\0'},{employeeCode:' '}])assert.equal((await c.edit(target.employee,patch)).status,400);
   assert.equal((await c.edit(e,{department:'Stale overwrite'})).status,409);
   const other=await c.create();assert.equal((await c.edit(other.employee,{employeeCode:target.employee.employeeCode})).status,409);
  });
  await t.test('competing revisions and same-key retries serialize without duplicated audits',async()=>{
   const x=(await c.create()).employee,changed=await Promise.all([c.edit(x,{department:'A'}),c.edit(x,{department:'B'})]);assert.deepEqual(changed.map(r=>r.status).sort(),[200,409]);
   const current=await(await c.request('/employees/'+x.id)).json(),key=randomUUID(),replays=await Promise.all([c.edit(current,{department:'C'},{key}),c.edit(current,{department:'C'},{key})]);assert.deepEqual(replays.map(r=>r.status),[200,200]);assert.deepEqual(await replays[0].json(),await replays[1].json());
   const count=(await c.db.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='EMPLOYEE_OPERATION' AND after_json->>'operationKey'=$1",['UC46:'+key])).rows[0].n;assert.equal(count,1);
  });
  await t.test('inactive employee cannot exercise UC46 even while their account is still ACTIVE',async()=>{
   const m=await c.create('MANAGER');const off=await c.edit(m.employee,{status:'INACTIVE'});assert.equal(off.status,200);const actor=await c.login(m.user);assert.ok(actor.permissions.includes('UC46'));
   assert.equal((await c.request('/employees',undefined,{actor})).status,403);assert.equal((await c.edit(target.employee,{department:'Denied'},{actor})).status,403);
  });
 }finally{await c.app.close();}
});
test('UC46 audit rollback preserves both profile and revision; safe same-key retry creates one record',async()=>{
 const c=await setup(),acquire=c.db.acquireClient.bind(c.db);let fail=false;c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(fail&&typeof sql==='string'&&sql.includes('INSERT INTO audit_logs')&&sql.includes('EMPLOYEE_OPERATION')){fail=false;throw Error('Injected employee audit failure');}return query(sql,...args);};client.release=(...args)=>{client.query=query;client.release=release;release(...args);};return client;};
 try{const user=await c.user(),body=c.body(user),key=randomUUID();fail=true;assert.equal((await c.request('/employees',body,{key})).status,500);assert.equal((await c.db.query('SELECT count(*)::int AS n FROM employees WHERE user_id=$1',[user.id])).rows[0].n,0);const replay=await c.request('/employees',body,{key});assert.equal(replay.status,201);const e=await replay.json(),editKey=randomUUID();
  fail=true;assert.equal((await c.edit(e,{department:'Must roll back'},{key:editKey})).status,500);const current=await(await c.request('/employees/'+e.id)).json();assert.equal(current.department,e.department);assert.equal(current.revision,e.revision);assert.equal((await c.edit(e,{department:'Must roll back'},{key:editKey})).status,200);
 }finally{c.db.acquireClient=acquire;await c.app.close();}
});
test('UC46 revalidates revoked sessions after request guard and advisory wait, without stale authorized writes',async()=>{
 const c=await setup(),manager=await c.create('MANAGER'),actor=await c.login(manager.user),target=(await c.create()).employee,key=randomUUID(),holder=await c.db.acquireClient();
 const acquire=c.db.acquireClient.bind(c.db);let signal;const reached=new Promise(r=>signal=r);c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(typeof sql==='string'&&sql.includes('pg_advisory_xact_lock(hashtextextended')&&args[0]?.[0]==='UC46:'+key)signal();return query(sql,...args);};client.release=(...args)=>{client.query=query;client.release=release;release(...args);};return client;};
 try{await holder.query('BEGIN');await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['UC46:'+key]);const pending=c.edit(target,{department:'Revoked session must not write'},{actor,key});await Promise.race([reached,pending.then(r=>{throw Error('Write terminated before lock barrier: '+r.status);})]);
  const logout=await c.request('/auth/logout',{}, {actor});assert.ok([200,201,204].includes(logout.status));await holder.query('COMMIT');assert.equal((await pending).status,401);const current=await(await c.request('/employees/'+target.id)).json();assert.equal(current.revision,target.revision);
 }finally{await holder.query('ROLLBACK');holder.release();c.db.acquireClient=acquire;await c.app.close();}
});
for(const kind of ['absolute','idle'])test('UC46 '+kind+' expiry uses live time after BEGIN/advisory wait rather than old transaction time',async()=>{
 const c=await setup(),manager=await c.create('MANAGER'),actor=await c.login(manager.user),target=(await c.create()).employee,key=randomUUID(),holder=await c.db.acquireClient();
 const acquire=c.db.acquireClient.bind(c.db);let signal;const reached=new Promise(r=>signal=r);c.db.acquireClient=async()=>{const client=await acquire(),query=client.query.bind(client),release=client.release.bind(client);client.query=async(sql,...args)=>{if(typeof sql==='string'&&sql.includes('pg_advisory_xact_lock(hashtextextended')&&args[0]?.[0]==='UC46:'+key){const start=(await query('SELECT transaction_timestamp()::text AS start')).rows[0].start;signal(start);}return query(sql,...args);};client.release=(...args)=>{client.query=query;client.release=release;release(...args);};return client;};
 try{await holder.query('BEGIN');await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['UC46:'+key]);const pending=c.edit(target,{department:'Expired authorization must not write'},{actor,key});const start=await Promise.race([reached,pending.then(r=>{throw Error('Write terminated before clock barrier: '+r.status);})]);await c.guard();
  // A midpoint makes the fixture valid at BEGIN but expired at actual resume, without sleeps.
  const column=kind==='absolute'?'expires_at':'last_activity_at',delta=kind==='absolute'?"interval '0 second'":"(SELECT setting_value::int * interval '1 minute' FROM system_settings WHERE setting_key='SESSION_IDLE_MINUTES')";
  const proof=(await c.db.query(`UPDATE auth_sessions SET ${column}=$2::timestamptz+(clock_timestamp()-$2::timestamptz)/2-(${delta}) WHERE user_id=$1 AND revoked_at IS NULL RETURNING (${column}+(${delta})>$2::timestamptz) AS valid_at_begin,(${column}+(${delta})<clock_timestamp()) AS expired_now`,[manager.user.id,start])).rows;
  assert.equal(proof.length,1);assert.equal(proof[0].valid_at_begin,true);assert.equal(proof[0].expired_now,true);await holder.query('COMMIT');assert.equal((await pending).status,401);
  const current=await(await c.request('/employees/'+target.id)).json();assert.equal(current.revision,target.revision);
 }finally{await holder.query('ROLLBACK');holder.release();c.db.acquireClient=acquire;await c.app.close();}
});
