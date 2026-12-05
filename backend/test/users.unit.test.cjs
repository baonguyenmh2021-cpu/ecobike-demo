require('reflect-metadata');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {plainToInstance}=require('class-transformer'),{validate}=require('class-validator');
const {accountQuery}=require('../dist/modules/users/users.controller'),{assertAccountTransition}=require('../dist/modules/users/users.service'),{AccountStatusDto}=require('../dist/modules/users/users.dto');
const admin={id:'2',username:'admin',roleId:'9',role:'ADMIN',status:'ACTIVE'};
test('UC62 policy protects self and last active ADMIN and never activates pending identities',()=>{
 assert.throws(()=>assertAccountTransition('2',admin,'LOCKED',1),/tự khóa/);
 assert.throws(()=>assertAccountTransition('1',admin,'LOCKED',0),/cuối cùng/);
 assert.doesNotThrow(()=>assertAccountTransition('1',admin,'LOCKED',1));
 assert.throws(()=>assertAccountTransition('1',admin,'ACTIVE',1),/đã ở/);
 assert.throws(()=>assertAccountTransition('1',{...admin,status:'PENDING_VERIFICATION'},'ACTIVE',1),/trạng thái khác/);
 assert.doesNotThrow(()=>assertAccountTransition('1',{...admin,status:'LOCKED'},'ACTIVE',1));
});
for(const q of [{page:'0'},{page:'1000000'},{q:['a','b']},{status:'PENDING_EMAIL'},{role:'ADMIN'},{q:'x\0'}])test('UC62 rejects malformed filter '+JSON.stringify(q),()=>assert.throws(()=>accountQuery(q)));
test('UC62 uses literal bounded account filters',()=>assert.deepEqual(accountQuery({q:' %_ ',status:'PENDING_VERIFICATION',page:'2'}),{q:'%_',status:'PENDING_VERIFICATION',page:2}));
test('UC62 DTO accepts only exact status/revision/reason, not client authority flags or account fields',async()=>{
 const valid={status:'LOCKED',reason:'Independent security decision',expectedRevision:'a'.repeat(64)};
 assert.equal((await validate(plainToInstance(AccountStatusDto,valid),{whitelist:true,forbidNonWhitelisted:true})).length,0);
 for(const extra of [{lastAdmin:false},{selfTarget:false},{roleId:'9'},{password:'invented'},{status:'PENDING_VERIFICATION'},{expectedRevision:'1'}])assert.ok((await validate(plainToInstance(AccountStatusDto,{...valid,...extra}),{whitelist:true,forbidNonWhitelisted:true})).length);
});
