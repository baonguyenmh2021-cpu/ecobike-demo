const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {setup:base}=require('./employee-fixture.cjs');
async function setup(){const c=await base();let ownerGrantAdded=false;
 const fixtureWrite=async work=>{await c.guard();const client=await c.db.acquireClient();try{await client.query('BEGIN');assert.equal((await client.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['ecobike:rbac-graph']);const result=await work(client);await client.query('COMMIT');return result;}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}};
 try{
 const ids=await fixtureWrite(async client=>{const permission=(await client.query("SELECT id::text AS id FROM permissions WHERE code='UC61'")).rows[0].id,owner=(await client.query("SELECT id::text AS id FROM roles WHERE code='OWNER'")).rows[0].id,account=(await client.query("SELECT id::text AS id FROM roles WHERE code='ACCOUNT_USER'")).rows[0].id;
 ownerGrantAdded=!!(await client.query('INSERT INTO role_permissions(role_id,permission_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING role_id',[owner,permission])).rowCount;
 const role=(await client.query('INSERT INTO roles(code,name) VALUES($1,$1) RETURNING id::text AS id,code',['R61_'+randomUUID().replaceAll('-','')])).rows[0];await client.query('INSERT INTO role_inheritance(role_id,parent_role_id) VALUES($1,$2)',[role.id,account]);await client.query("INSERT INTO role_permissions(role_id,permission_id) SELECT $1,id FROM permissions WHERE code='UC20'",[role.id]);return {role,account,owner,permission};});
 const adminUser=await c.user('ADMIN'),admin=await c.login(adminUser),targetUser=await c.user();await fixtureWrite(client=>client.query('UPDATE users SET role_id=$2 WHERE id=$1',[targetUser.id,ids.role.id]));const target=await c.login(targetUser);
 const config=async()=>{const r=await c.request('/admin/rbac',undefined,{actor:admin});assert.equal(r.status,200);return r.json();};
 const body=async()=>{const g=await config();return {roleId:ids.role.id,expectedRevision:g.revision,permissionIds:[g.permissions.find(p=>p.code==='UC21').id],parentRoleIds:[ids.account],reason:'Thay đổi nhiệm vụ có đối soát độc lập'};};
 const propose=(input,options={})=>c.request('/admin/rbac/requests',input,{actor:admin,...options});
 const decide=(proposal,decision='APPROVED',options={})=>c.request('/approvals/'+proposal.id+'/decision',{expectedVersion:proposal.version,expectedRevision:proposal.sourceRevision,decision,reason:'Owner kiểm tra gói và quyết định độc lập'},{actor:c.actors.owner,...options});
 const apply=(proposal,options={})=>c.request('/admin/rbac/apply',{requestId:proposal.id,expectedVersion:proposal.version,expectedRevision:proposal.sourceRevision,reason:'Admin áp dụng đúng nội dung đã được duyệt'},{actor:admin,...options});
 const submit=async()=>{const r=await propose(await body());assert.equal(r.status,201);return r.json();};
 const finish=async()=>{try{if(ownerGrantAdded)await fixtureWrite(client=>client.query('DELETE FROM role_permissions WHERE role_id=$1 AND permission_id=$2',[ids.owner,ids.permission]));}finally{await c.app.close();}};
 return {...c,...ids,admin,adminUser,target,targetUser,fixtureWrite,config,body,propose,decide,apply,submit,finish};
 }catch(e){if(ownerGrantAdded)await fixtureWrite(client=>client.query("DELETE FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE code='OWNER') AND permission_id=(SELECT id FROM permissions WHERE code='UC61')"));await c.app.close();throw e;}
}
module.exports={setup};
