import {requestJson} from '../../services/http-client';
export type Employee={id:string;userId:string;employeeCode:string;department:string|null;status:string;revision:string;username?:string;accountStatus?:string;role?:string;accountLockPending?:boolean};
export type EmployeeSummary=Omit<Employee,'revision'>;
export type Candidate={id:string;username:string;accountStatus:string;role:string};
export type EmployeeFields={employeeCode:string;department:string;status:string};
export const employees=(q:string,status:string,page:number)=>requestJson<{rows:EmployeeSummary[];total:number;page:number;pageSize:number}>('/employees?'+new URLSearchParams({q,status,page:String(page)}));
export const employee=(id:string)=>requestJson<Employee>('/employees/'+encodeURIComponent(id));
export const candidates=(q:string,page:number)=>requestJson<{rows:Candidate[];total:number}>('/employees/candidates?'+new URLSearchParams({q,page:String(page)}));
export const saveEmployee=(id:string|undefined,body:EmployeeFields&{userId?:string;reason?:string;expectedRevision?:string},csrf:string,key:string,signal:AbortSignal)=>requestJson<Employee>('/employees'+(id?'/'+encodeURIComponent(id):''),{method:id?'PATCH':'POST',body:JSON.stringify(body),headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},signal});
