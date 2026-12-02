import {requestJson} from '../../services/http-client';
export interface PurchaseOrder {id:string;code:string;status:string;version:number;total:string;supplier:string;createdAt:string;}
export interface PurchaseDetail extends PurchaseOrder {
  supplierId:string;approvedAt:string|null;
  lines:Array<{id:string;productId:string;sku:string;name:string;quantity:number;received:number;unitCost:string;total:string}>;
  approval:{id:string;status:string;requestedVersion:number;approvalUseCase:string|null}|null;
}
export interface PurchaseOptions {products:Array<{id:string;sku:string;name:string}>;suppliers:Array<{id:string;name:string}>;managerLimit:string|null;}
export const purchaseStatuses:Record<string,string>={DRAFT:'Bản nháp',SUBMITTED:'Chờ duyệt',APPROVED:'Đã duyệt',SENT:'Đã gửi nhà cung cấp',PARTIALLY_RECEIVED:'Đã nhận một phần',RECEIVED:'Đã nhận đủ',REJECTED:'Từ chối',CANCELED:'Đã hủy'};
export function purchaseMoney(value:string) {const [whole,fraction='00']=value.split('.');return `${BigInt(whole).toLocaleString('vi-VN')}${fraction.padEnd(2,'0')==='00'?'':','+fraction.padEnd(2,'0')} ₫`;}
export const purchaseOptions=(productQuery:string,supplierQuery:string)=>requestJson<PurchaseOptions>(`/purchase-orders/options?${new URLSearchParams({productQuery,supplierQuery})}`);
export const purchaseList=(page:number,status:string)=>requestJson<{total:number;orders:PurchaseOrder[]}>(`/purchase-orders?${new URLSearchParams({page:String(page),status})}`);
export const purchaseDetail=(id:string)=>requestJson<PurchaseDetail>(`/purchase-orders/${encodeURIComponent(id)}`);
export const createPurchase=(input:{supplierId:string;lines:Array<{productId:string;quantity:number;unitCost:string}>},csrf:string,key:string)=>requestJson<{id:string}>('/purchase-orders',{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export const submitPurchase=(id:string,expectedVersion:number,csrf:string,key:string)=>requestJson<{approvalUseCase:string}>(`/purchase-orders/${encodeURIComponent(id)}/submit`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify({expectedVersion})});
