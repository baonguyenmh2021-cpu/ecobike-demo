import {requestJson} from '../../services/http-client';
export interface ReceiptSummary {id:string;code:string;receivedAt:string;qcStatus:string;received:string;accepted:string;rejected:string;pending:string}
export interface ReceiptSourceLine {id:string;productId:string;sku:string;name:string;kind:string;ordered:number;received:number;remaining:string;unitCost:string;onHand:number|null;reserved:number|null;quarantine:number|null;available:string|null;averageCost:string|null}
export interface ReceiptInspection {source:{id:string;code:string;status:string;version:number;supplier:string;approvedAt:string|null;total:string};lines:ReceiptSourceLine[];receipts:ReceiptSummary[];total:number;page:number;pageSize:number}
export interface ReceiptItem {id:string;sku:string;name:string;kind:string;purchaseOrderItemId:string|null;received:number;accepted:number;rejected:number;pending:number;unitCost:string|null;note:string|null;vehicleCount:number}
export interface ReceiptDetail {receipt:{id:string;code:string;purchaseOrderId:string|null;receivedAt:string;qcStatus:string};items:ReceiptItem[];total:number;page:number;pageSize:number}
export interface ReceiptVehicle {frameNumber:string;motorNumber?:string;batterySerial?:string;quality:'ACCEPTED'|'REJECTED'|'PENDING'}
export interface ReceiptInput {purchaseOrderId:string;expectedVersion:number;lines:Array<{purchaseOrderItemId:string;received:number;accepted:number;rejected:number;pending:number;note:string;vehicles:ReceiptVehicle[]}>}
export const inspectReceipts=(id:string,page:number)=>requestJson<ReceiptInspection>(`/purchase-orders/${encodeURIComponent(id)}/receipts?page=${page}`);
export const receiptDetail=(id:string,page:number)=>requestJson<ReceiptDetail>(`/goods-receipts/${encodeURIComponent(id)}?page=${page}`);
export const createReceipt=(input:ReceiptInput,csrf:string,key:string)=>requestJson<{id:string;code:string}>('/goods-receipts',{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export interface ReceiptUnit {qcSource?:string;recoveryCountId?:string|null;id:string;frameNumber:string;motorNumber:string|null;batterySerial:string|null;status:string}
export const receiptUnits=(id:string,itemId:string,page:number)=>requestJson<{units:ReceiptUnit[];total:number}>(`/goods-receipts/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/units?page=${page}`);
export const resolveReceiptQc=(id:string,input:{itemId:string;expectedPending:number;accepted:number;rejected:number;note:string;vehicles:Array<{id:string;quality:'ACCEPTED'|'REJECTED'}>},csrf:string,key:string)=>requestJson(`/goods-receipts/${encodeURIComponent(id)}/qc`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
