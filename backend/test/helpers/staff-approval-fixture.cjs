const {randomUUID}=require('node:crypto'),assert=require('node:assert/strict');
async function setup(){const c=await require('./employee-fixture.cjs').setup();const adminUser=await c.user('ADMIN'),ownerUser=await c.user('OWNER'),admin=await c.login(adminUser),owner=await c.login(ownerUser);
 const options=async()=>{const r=await c.request('/admin/staff-account-options',undefined,{actor:admin});assert.equal(r.status,200);return r.json();};
 const body=async(code='ADMIN')=>{const o=await options(),role=o.roles.find(r=>r.code===code),suffix=randomUUID().replaceAll('-','');return{username:'priv_'+suffix,email:suffix+'@example.test',roleId:role.id,expectedRoleRevision:o.revision,employeeCode:'PV-'+suffix,department:'Administration',reason:'Create privileged staff with independent Owner approval'};};
 const propose=(input,extra={})=>c.request('/staff-account-requests',input,{actor:admin,...extra});
 const submit=async(code)=>{const input=await body(code),r=await propose(input);assert.equal(r.status,201);return {...await r.json(),input};};
 const decision=(p,decision='APPROVED',extra={})=>c.request('/staff-account-requests/'+p.id+'/decision',{expectedVersion:p.version,expectedRevision:p.sourceRevision,decision,reason:'Independent Owner verifies frozen account package',...extra.body},{actor:owner,...extra});
 const activate=(p,extra={})=>c.request('/staff-account-requests/'+p.id+'/activate',{expectedVersion:p.version,expectedRevision:p.sourceRevision,reason:'Activate only independently approved account package',...extra.body},{actor:admin,...extra});
 const counts=async input=>({users:(await c.db.query('SELECT count(*)::int AS n FROM users WHERE username=$1',[input.username])).rows[0].n,employees:(await c.db.query('SELECT count(*)::int AS n FROM employees WHERE employee_code=$1',[input.employeeCode])).rows[0].n,outbox:(await c.db.query('SELECT count(*)::int AS n FROM notifications WHERE recipient=$1',[input.email])).rows[0].n});
 return{...c,adminUser,ownerUser,admin,owner,options,body,propose,submit,decision,activate,counts};
}
module.exports={setup};
