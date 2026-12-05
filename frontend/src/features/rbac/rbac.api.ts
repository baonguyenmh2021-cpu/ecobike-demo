import {getJson} from '../../services/http-client';
export type RbacReview={
 roles:{id:string;code:string;name:string;isAbstract:boolean;parentRoleIds:string[];ancestorRoleIds:string[];directPermissionIds:string[];effectivePermissions:{permissionId:string;code:string;sourceRoleIds:string[]}[];affectedByCycle:boolean}[];
 permissions:{id:string;code:string;module:string;action:string}[];
 inheritance:{roleId:string;parentRoleId:string}[];
 diagnostics:{hasCycles:boolean;cycleRoleIds:string[]};revision:string;asOf:string;mode:'READ_ONLY';
};
export const readRbac=()=>getJson<RbacReview>('/admin/rbac');
