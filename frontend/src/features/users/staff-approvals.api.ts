import {requestJson} from '../../services/http-client';
import type {StaffInput,StaffReceipt} from './staff-accounts.api';
export type StaffRequest={id:string;status:string;version:number;sourceRevision:string;requestedBy:string;approverId:string|null;createdAt:string;decisionReason:string|null;intent:StaffInput;role:{id:string;code:string;name:string};canDecide:boolean;canActivate:boolean;canApprove?:boolean;sourceCurrent?:boolean;expired?:boolean;issues?:string[];activationReceipt:StaffReceipt|null};
export type StaffRequestRow=StaffRequest|{id:string;status:'BLOCKED';diagnostic:string};
export const staffApprovalAccess=()=>requestJson<{canPropose:boolean;canDecide:boolean}>('/staff-account-requests/access');
export const staffRequests=(page:number)=>requestJson<{rows:StaffRequestRow[];total:number;page:number;pageSize:number}>('/staff-account-requests?page='+page);
export const staffRequest=(id:string)=>requestJson<StaffRequest>('/staff-account-requests/'+encodeURIComponent(id));
export const proposeStaff=(body:StaffInput,csrf:string,key:string)=>requestJson<{id:string;status:string}>('/staff-account-requests',{method:'POST',body:JSON.stringify(body),headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key}});
export const staffRequestAction=(id:string,action:'decision'|'activate',body:{expectedVersion:number;expectedRevision:string;reason:string;decision?:'APPROVED'|'REJECTED'},csrf:string,key:string)=>requestJson('/staff-account-requests/'+encodeURIComponent(id)+'/'+action,{method:'POST',body:JSON.stringify(body),headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key}});
