require('reflect-metadata');
const {test}=require('node:test'),assert=require('node:assert/strict'),{validateSync}=require('class-validator');
const {employeeQuery}=require('../dist/modules/employees/employees.controller'),{CreateEmployeeDto,UpdateEmployeeDto}=require('../dist/modules/employees/employees.dto');
for(const q of [{page:'0'},{page:'1000000'},{q:['x','y']},{status:'ADMIN'},{role:'OWNER'},{q:'\0'},{q:'a'.repeat(101)}])test('UC46 rejects malformed search '+JSON.stringify(q),()=>assert.throws(()=>employeeQuery(q),e=>e.getStatus()===400));
test('UC46 literal text and independent page filters stay explicit',()=>assert.deepEqual(employeeQuery({q:'  %_sales  ',status:'INACTIVE',page:'2'}),{q:'%_sales',status:'INACTIVE',page:2}));
test('UC46 candidate scope accepts no status/role override',()=>assert.throws(()=>employeeQuery({status:'ACTIVE'},true),e=>e.getStatus()===400));
test('UC46 DTO permits only profile fields and independent account linking on create',()=>{
 const create=Object.assign(new CreateEmployeeDto(),{userId:'10',employeeCode:'NV01',department:'Kho',status:'ACTIVE'});assert.equal(validateSync(create,{whitelist:true,forbidNonWhitelisted:true}).length,0);
 const edit=Object.assign(new UpdateEmployeeDto(),{employeeCode:'NV01',department:'Kho',status:'INACTIVE',expectedRevision:'a'.repeat(64),reason:'Nghỉ việc có đối chiếu'});assert.equal(validateSync(edit,{whitelist:true,forbidNonWhitelisted:true}).length,0);
 for(const injected of [{roleId:'1'},{password:'secret'},{userId:'1'},{email:'x@example.test'}])assert.ok(validateSync(Object.assign(new UpdateEmployeeDto(),edit,injected),{whitelist:true,forbidNonWhitelisted:true}).length);
});
test('UC46 permission recheck uses caller client, rejects revoked/limited/wrong identity and never touches a session',async()=>{
 const {SessionService}=require('../dist/modules/auth/session.service');const client={caller:true};let current={user_id:'10',role_id:'4',session_scope:'FULL'},permissions=['UC46'],reads=0;
 const sessions=new SessionService({findSession:async(hash,c,liveClock)=>{assert.equal(c,client);assert.equal(liveClock,true);reads++;return current;}},{},{effectivePermissions:async(role,c)=>{assert.equal(role,'4');assert.equal(c,client);return permissions;}});
 await sessions.requirePermissionOnClient(client,'A'.repeat(43),'10','UC46');assert.equal(reads,1);
 permissions=[];await assert.rejects(()=>sessions.requirePermissionOnClient(client,'A'.repeat(43),'10','UC46'),e=>e.getStatus()===403);
 permissions=['UC46'];current.session_scope='PASSWORD_CHANGE_ONLY';await assert.rejects(()=>sessions.requirePermissionOnClient(client,'A'.repeat(43),'10','UC46'),e=>e.getStatus()===403);
 current.session_scope='FULL';await assert.rejects(()=>sessions.requirePermissionOnClient(client,'A'.repeat(43),'11','UC46'),e=>e.getStatus()===401);current=null;await assert.rejects(()=>sessions.requirePermissionOnClient(client,'A'.repeat(43),'10','UC46'),e=>e.getStatus()===401);
});
