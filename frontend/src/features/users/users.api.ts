import {requestJson} from '../../services/http-client';
export type AccountSummary={id:string;username:string;roleId:string;role:string;status:string;employeeCode?:string|null;workingStatus?:string|null};
export type AccountDetail=AccountSummary&{revision:string;profile:{employeeCode:string;workingStatus:string}|null;canLock:boolean;canUnlock:boolean};
export const accounts=(q:string,status:string,page:number)=>requestJson<{rows:AccountSummary[];total:number;page:number;pageSize:number}>('/admin/users?'+new URLSearchParams({q,status,page:String(page)}));
export const account=(id:string)=>requestJson<AccountDetail>('/admin/users/'+encodeURIComponent(id));
export const changeStatus=(id:string,body:{status:'ACTIVE'|'LOCKED';expectedRevision:string;reason:string},csrf:string,key:string,signal:AbortSignal)=>requestJson<AccountSummary&{revision:string}>('/admin/users/'+encodeURIComponent(id)+'/status',{method:'PATCH',body:JSON.stringify(body),headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},signal});
