import {requestJson} from '../../services/http-client';
export type StaffOptions={roles:{id:string;code:string;name:string;eligible:boolean;privilegedEligible?:boolean;reason:string|null}[];revision:string;credentialPolicy:{ready:boolean;hours:number|null;encryptionReady:boolean};privilegedApproval:string};
export type StaffInput={username:string;email:string;roleId:string;expectedRoleRevision:string;employeeCode:string;department:string;reason:string};
export type StaffReceipt={id:string;username:string;role:string;employeeCode:string;mustChangePassword:boolean;temporaryPasswordExpiresAt:string;deliveryAtCreation:'QUEUED'};
export const staffOptions=()=>requestJson<StaffOptions>('/admin/staff-account-options');
export const createStaff=(body:StaffInput,csrf:string,key:string)=>requestJson<StaffReceipt>('/admin/users',{method:'POST',body:JSON.stringify(body),headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key}});
