import {requestJson} from '../../services/http-client';
export interface CountStock {productId:string;sku:string;name:string;kind:string;systemQty:number;reservedQty:number;quarantineQty:number;inventoryVersion:number;units:Array<{id:string;frameNumber:string;status:string;reservedOrderId:string|null}>}
export interface CountSnapshot {snapshotId:string;capturedAt:string;stocks:CountStock[]}
export interface CountInput {snapshotId:string;items:Array<{productId:string;expectedInventoryVersion:number;countedQty:number;frameNumbers:string[];reason:string}>}
export interface CountRow {id:string;code:string;status:string;countedAt:string;version:number}
export interface CountDetail extends CountRow {createdBy:string;approvedBy:string|null;approval:null|{id:string;status:string;version:number;authority:string;reason:string;approverId:string|null;decidedAt:string|null};items:Array<{id:string;productId:string;sku:string;name:string;kind:string;vehicleUnitId:string|null;frameNumber:string|null;systemQty:number;countedQty:number;inventoryVersion:number;reason:string}>}
export const countOptions=(q:string,page:number)=>requestJson<{products:Array<{id:string;sku:string;name:string;kind:string}>;total:number;page:number}>(`/stock-counts/options?${new URLSearchParams({q,page:String(page)})}`);
export const countList=(status:string,page:number)=>requestJson<{counts:CountRow[];total:number;page:number}>(`/stock-counts?${new URLSearchParams({status,page:String(page)})}`);
export const countDetail=(id:string)=>requestJson<CountDetail>(`/stock-counts/${encodeURIComponent(id)}`);
const post=<T,>(path:string,body:unknown,csrf:string,key:string)=>requestJson<T>(path,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(body)});
export const captureCount=(productIds:string[],csrf:string,key:string)=>post<CountSnapshot>('/stock-counts/snapshots',{productIds},csrf,key);
export const createCount=(body:CountInput,csrf:string,key:string)=>post<CountRow>('/stock-counts',body,csrf,key);
export const submitCount=(id:string,expectedVersion:number,reason:string,csrf:string,key:string)=>post<{id:string;status:string;version:number;approvalId:string;authority:string}>(`/stock-counts/${encodeURIComponent(id)}/submit`,{expectedVersion,reason},csrf,key);
export const countStatus=(s:string)=>({DRAFT:'Nháp',SUBMITTED:'Chờ Chủ cửa hàng duyệt',APPROVED:'Đã duyệt, chưa áp dụng',REJECTED:'Đã từ chối',APPLIED:'Đã áp dụng'}[s]??s);
