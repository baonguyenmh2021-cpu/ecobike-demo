const {test}=require('node:test'),assert=require('node:assert/strict');
const {reviewGraph}=require('../dist/modules/rbac/rbac-review');
const role=id=>({id,code:'ROLE_'+id,name:'Role '+id,isAbstract:id==='1'});
const permission=id=>({id,code:'UC'+id,module:'test',action:'read'});
test('UC61 review distinguishes direct, transitive and diamond grant sources without duplicate effective permissions',()=>{
 const roles=['1','2','3','4','5'].map(role),permissions=['1','2','3'].map(permission);
 const edges=[['2','1'],['3','1'],['4','2'],['4','3']].map(([roleId,parentRoleId])=>({roleId,parentRoleId}));
 const grants=[['1','1'],['2','2'],['3','2'],['4','2']].map(([roleId,permissionId])=>({roleId,permissionId}));
 const before=JSON.stringify({roles,permissions,edges,grants}),r=reviewGraph(roles,permissions,edges,grants),child=r.roles[3];
 assert.deepEqual(child.parentRoleIds,['2','3']);assert.deepEqual(child.ancestorRoleIds,['1','2','3']);assert.deepEqual(child.directPermissionIds,['2']);
 assert.deepEqual(child.effectivePermissions,[{permissionId:'1',code:'UC1',sourceRoleIds:['1']},{permissionId:'2',code:'UC2',sourceRoleIds:['2','3','4']}]);assert.equal(child.affectedByCycle,false);assert.deepEqual(r.roles[4].effectivePermissions,[]);assert.deepEqual(r.diagnostics,{cycleRoleIds:[],hasCycles:false});assert.equal(JSON.stringify({roles,permissions,edges,grants}),before);
});
test('UC61 review terminates on stored self/cross cycles, marks cycle members and dependent roles but not unrelated roles',()=>{
 const roles=['1','2','3','4','5'].map(role),r=reviewGraph(roles,[permission('1')],[['1','2'],['2','1'],['3','1'],['4','4']].map(([roleId,parentRoleId])=>({roleId,parentRoleId})),[{roleId:'2',permissionId:'1'}]);
 assert.deepEqual(r.diagnostics,{cycleRoleIds:['1','2','4'],hasCycles:true});assert.deepEqual(r.roles.map(r=>r.affectedByCycle),[true,true,true,true,false]);assert.deepEqual(r.roles[2].effectivePermissions,[{permissionId:'1',code:'UC1',sourceRoleIds:['2']}]);assert.equal(r.roles[0].ancestorRoleIds.includes('1'),false);
});
test('UC61 exact differently-sized bigint IDs remain distinct and empty graph is honest',()=>{
 const low='9900000000000001',high='10000000000000001',r=reviewGraph([role(low),role(high)],[permission(high)],[{roleId:high,parentRoleId:low}],[{roleId:low,permissionId:high}]);assert.deepEqual(r.roles[1].parentRoleIds,[low]);assert.deepEqual(r.roles[1].effectivePermissions[0].sourceRoleIds,[low]);assert.equal(r.roles[1].effectivePermissions[0].permissionId,high);assert.deepEqual(reviewGraph([],[],[],[]),{roles:[],permissions:[],inheritance:[],diagnostics:{cycleRoleIds:[],hasCycles:false}});
});
