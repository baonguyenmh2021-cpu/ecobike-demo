const {randomUUID,createHash}=require('node:crypto'),assert=require('node:assert/strict');
async function unlinkedStaff(db,actor,role='SALES_STAFF'){
 assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
 return(await db.query(`INSERT INTO users(username,role_id,status,password_hash) SELECT $1,r.id,'ACTIVE',u.password_hash FROM users u CROSS JOIN roles r WHERE u.id=$2 AND r.code=$3 RETURNING id::text AS id,username`,['emp_'+randomUUID(),actor,role])).rows[0];
}
async function setup(){const {setup:base}=require('./stock-count-fixture.cjs');const c=await base();
 const guard=async()=>{assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);assert.equal((await c.db.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);};
 const request=(path,body,options={})=>{const actor=options.actor??c.actors.manager;return fetch(c.base+path,{method:options.method??(body===undefined?'GET':'POST'),headers:{cookie:actor.cookie,'content-type':'application/json','x-csrf-token':options.csrf??actor.csrfToken,'idempotency-key':options.key??randomUUID()},...(body===undefined?{}:{body:JSON.stringify(body)})});};
 const user=async(role='SALES_STAFF')=>unlinkedStaff(c.db,c.actors.manager.user.id,role);
 const body=user=>({userId:user.id,employeeCode:'NV-'+randomUUID(),department:'Bộ phận thử nghiệm',status:'ACTIVE'});
 const create=async(role)=>{const u=await user(role),input=body(u),r=await request('/employees',input);assert.equal(r.status,201);return {user:u,employee:await r.json(),input};};
 const edit=(e,patch={},options={})=>request('/employees/'+e.id,{employeeCode:e.employeeCode,department:e.department??'',status:e.status,expectedRevision:e.revision,reason:'Cập nhật hồ sơ nhân sự có căn cứ',...patch},{...options,method:'PATCH'});
 const login=async u=>{const r=await fetch(c.base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({identifier:u.username,password:'Demo@1234'})});assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];return {cookie,...await(await fetch(c.base+'/auth/me',{headers:{cookie}})).json()};};
 const accountDigest=async id=>createHash('sha256').update(JSON.stringify({user:(await c.db.query('SELECT * FROM users WHERE id=$1',[id])).rows,sessions:(await c.db.query('SELECT * FROM auth_sessions WHERE user_id=$1 ORDER BY id',[id])).rows})).digest('hex');
 return {...c,guard,request,user,body,create,edit,login,accountDigest};
}
module.exports={setup,unlinkedStaff};
