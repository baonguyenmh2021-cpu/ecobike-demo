import {BadRequestException,ConflictException,ForbiddenException} from '@nestjs/common';
import {reviewGraph} from './rbac-review';
import {graphHash,type Graph} from './rbac-graph';
export type RbacActor={id:string;roleId:string;role:string;isAbstract:boolean;status:string;mustChangePassword:boolean};
export const native=(a:string,b:string)=>BigInt(a)<BigInt(b)?-1:BigInt(a)>BigInt(b)?1:0;
export function normalizeIds(ids:string[]){
 if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||! /^[1-9]\d{0,18}$/.test(id)||BigInt(id)>9223372036854775807n)||new Set(ids).size!==ids.length)throw new BadRequestException('Danh sách ID không hợp lệ hoặc bị trùng.');
 return [...ids].sort(native);
}
export function proposeGraph(before:Graph,roleId:string,permissionIds:string[],parentRoleIds:string[]){
 permissionIds=normalizeIds(permissionIds);parentRoleIds=normalizeIds(parentRoleIds);
 if(!before.roles.some(r=>r.id===roleId)||permissionIds.some(id=>!before.permissions.some(p=>p.id===id))||parentRoleIds.some(id=>!before.roles.some(r=>r.id===id)))throw new BadRequestException('Vai trò hoặc quyền không tồn tại.');
 const after={...before,grants:[...before.grants.filter(g=>g.roleId!==roleId),...permissionIds.map(permissionId=>({roleId,permissionId}))].sort((a,b)=>native(a.roleId,b.roleId)||native(a.permissionId,b.permissionId)),inheritance:[...before.inheritance.filter(e=>e.roleId!==roleId),...parentRoleIds.map(parentRoleId=>({roleId,parentRoleId}))].sort((a,b)=>native(a.roleId,b.roleId)||native(a.parentRoleId,b.parentRoleId))};
 if(graphHash(before)===graphHash(after))throw new ConflictException('Đề xuất không thay đổi cấu hình.');
 const old=reviewGraph(before.roles,before.permissions,before.inheritance,before.grants),next=reviewGraph(after.roles,after.permissions,after.inheritance,after.grants);
 if(next.diagnostics.hasCycles)throw new ConflictException('Quan hệ kế thừa tạo hoặc còn chu trình.');
 const account=next.roles.find(r=>r.code==='ACCOUNT_USER');
 if(!account||!account.isAbstract||account.parentRoleIds.length||!['UC02','UC03'].every(code=>account.effectivePermissions.some(p=>p.code===code)))throw new ConflictException('Phải bảo toàn vai trò kỹ thuật ACCOUNT_USER và quyền đăng xuất/đổi mật khẩu.');
 const affected=next.roles.filter(r=>r.id===roleId||r.ancestorRoleIds.includes(roleId)||old.roles.find(o=>o.id===r.id)!.ancestorRoleIds.includes(roleId));
 if(affected.some(r=>!r.isAbstract&&!r.ancestorRoleIds.includes(account.id)))throw new ConflictException('Vai trò nghiệp vụ phải kế thừa ACCOUNT_USER.');
 const admin=next.roles.find(r=>r.code==='ADMIN');
 if(!admin||admin.isAbstract||!['UC02','UC03','UC60','UC61','UC62','UC63','UC64'].every(code=>admin.effectivePermissions.some(p=>p.code===code)))throw new ConflictException('Không được vô hiệu hóa quyền quản trị nền tảng.');
 return {after,old,next,changedRoleIds:next.roles.filter(r=>graphHash(r.effectivePermissions.map(p=>p.code).sort())!==graphHash(old.roles.find(o=>o.id===r.id)!.effectivePermissions.map(p=>p.code).sort())).map(r=>r.id)};
}
export function forbidOwnGain(plan:ReturnType<typeof proposeGraph>,actor:RbacActor){
 const old=plan.old.roles.find(r=>r.id===actor.roleId),next=plan.next.roles.find(r=>r.id===actor.roleId);
 if(!old||!next||next.effectivePermissions.some(p=>!old.effectivePermissions.some(o=>o.code===p.code)))throw new ForbiddenException('Không được đề xuất, duyệt hoặc áp dụng thay đổi tự tăng quyền.');
}
