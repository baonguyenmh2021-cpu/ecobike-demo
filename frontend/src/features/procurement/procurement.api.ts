import {requestJson} from '../../services/http-client';
export interface PurchaseOrder {id:string;code:string;status:string;version:number;total:string;supplier:string;createdAt:string;}
export interface PurchaseDetail extends PurchaseOrder {
  supplierId:string;approvedAt:string|null;
  cancellation?:{kind:'DRAFT'|'APPROVED';reason:string;actorId:string;recordedAt:string}|null;
  lines:Array<{id:string;productId:string;sku:string;name:string;quantity:number;received:number;unitCost:string;total:string}>;
  approval:{id:string;status:string;requestedVersion:number;approvalUseCase:string|null}|null;
  transmission:{mode:'MANUAL_EVIDENCE';channel:'EMAIL'|'SUPPLIER_PORTAL'|'IN_PERSON';reference:string;evidenceUrl:string;sentAt:string;recordedAt:string;recordedBy:string;approvalId:string;purchaseOrderCode:string;total:string;supplier:{id:string;name:string};lines:Array<{productId:string;sku:string;name:string;quantity:number;unitCost:string}>;budgetPeriod:string}|null;
}
export interface PurchaseOptions {products:Array<{id:string;sku:string;name:string}>;suppliers:Array<{id:string;name:string}>;managerLimit:string|null;}
export const purchaseStatuses:Record<string,string>={DRAFT:'Bản nháp',SUBMITTED:'Chờ duyệt',APPROVED:'Đã duyệt',SENT:'Đã gửi nhà cung cấp',PARTIALLY_RECEIVED:'Đã nhận một phần',RECEIVED:'Đã nhận đủ',CLOSED:'Đã đóng',REJECTED:'Từ chối',CANCELED:'Đã hủy'};
export function purchaseMoney(value:string) {const negative=value.startsWith('-');const [whole,fraction='00']=(negative?value.slice(1):value).split('.');return `${negative?'-':''}${BigInt(whole).toLocaleString('vi-VN')}${fraction.padEnd(2,'0')==='00'?'':','+fraction.padEnd(2,'0')} ₫`;}
export const purchaseOptions=(productQuery:string,supplierQuery:string)=>requestJson<PurchaseOptions>(`/purchase-orders/options?${new URLSearchParams({productQuery,supplierQuery})}`);
export const purchaseList=(page:number,status:string)=>requestJson<{total:number;orders:PurchaseOrder[]}>(`/purchase-orders?${new URLSearchParams({page:String(page),status})}`);
export const purchaseDetail=(id:string)=>requestJson<PurchaseDetail>(`/purchase-orders/${encodeURIComponent(id)}`);
export const createPurchase=(input:{supplierId:string;lines:Array<{productId:string;quantity:number;unitCost:string}>},csrf:string,key:string)=>requestJson<{id:string}>('/purchase-orders',{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export const editDraftPurchase=(id:string,input:{supplierId:string;expectedVersion:number;reason:string;lines:Array<{productId:string;quantity:number;unitCost:string}>},csrf:string,key:string)=>requestJson<{id:string;status:'DRAFT';version:number;total:string}>(`/purchase-orders/${encodeURIComponent(id)}/draft`,{method:'PATCH',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export const submitPurchase=(id:string,expectedVersion:number,csrf:string,key:string)=>requestJson<{approvalUseCase:string}>(`/purchase-orders/${encodeURIComponent(id)}/submit`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify({expectedVersion})});
export const cancelApprovedPurchase=(id:string,input:{expectedVersion:number;reason:string},csrf:string,key:string)=>requestJson(`/purchase-orders/${encodeURIComponent(id)}/cancel-approved`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export const cancelDraftPurchase=(id:string,input:{expectedVersion:number;reason:string},csrf:string,key:string)=>requestJson<{id:string;status:'CANCELED';version:number;total:string}>(`/purchase-orders/${encodeURIComponent(id)}/cancel-draft`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export const recordSupplierSend=(id:string,input:{expectedVersion:number;channel:string;reference:string;evidenceUrl:string;sentAt:string},csrf:string,key:string)=>requestJson(`/purchase-orders/${encodeURIComponent(id)}/supplier-send`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
