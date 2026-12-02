import {requestJson} from '../../services/http-client';
export interface MonthlyBudget {period:string;timeZone:string;state:string;allocated:string|null;used:string;remaining:string|null;candidate:string;projectedRemaining:string|null;utilizationPercent:string|null;projectedUtilizationPercent:string|null;}
export interface ApprovalRow {id:string;status:string;requestedVersion:number;amount:string;code:string;purchaseOrderId:string;supplier:string;requester:string;createdAt:string;}
export interface ApprovalDetail {id:string;status:string;requestedVersion:number;amount:string;expired:boolean;selfRequested:boolean;reason:string|null;approver:string|null;decidedAt:string|null;budget:MonthlyBudget;
 order:{id:string;code:string;status:string;version:number;total:string;supplier:string;supplierStatus:string;lines:Array<{productId:string;sku:string;name:string;quantity:number;received:number;unitCost:string;status:string}>};}
export const approvalBase=(large:boolean)=>large?'/large-purchase-approvals':'/purchase-approvals';
export const listApprovals=(large:boolean,page:number,status:string)=>requestJson<{total:number;requests:ApprovalRow[];managerLimit:string}>(`${approvalBase(large)}?${new URLSearchParams({page:String(page),status})}`);
export const readApproval=(large:boolean,id:string)=>requestJson<ApprovalDetail>(`${approvalBase(large)}/${encodeURIComponent(id)}`);
export const decideApproval=(large:boolean,id:string,input:{expectedVersion:number;decision:string;reason:string},csrf:string,key:string)=>requestJson(`${approvalBase(large)}/${encodeURIComponent(id)}/decision`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export const readBudget=(period:string)=>requestJson<MonthlyBudget>(`/purchase-budgets/${encodeURIComponent(period)}`);
export const configureBudget=(period:string,input:{amount:string;expectedAmount:string|null;reason:string},csrf:string,key:string)=>requestJson<MonthlyBudget>(`/purchase-budgets/${encodeURIComponent(period)}`,{method:'PUT',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
