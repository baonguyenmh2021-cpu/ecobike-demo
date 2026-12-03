import {requestJson} from '../../services/http-client';
export interface SupplierFields {code:string;name:string;status:string}
export interface Supplier {id:string;code:string;name:string;status:string|null;revision:string}
export type SupplierListItem=Omit<Supplier,'revision'>;
export interface SupplierHistory {kind:string;page:number;pageSize:number;total:number;supplier:Supplier;rows:Array<{id:string;code?:string;status:string;total?:string;paid?:string;outstanding?:string|null;balanceValid?:boolean;sourceMatches?:boolean;sourceType?:string;sourceId?:string;dueAt?:string|null;createdAt?:string;trackingCode?:string;purchaseOrderCode?:string;deliveredAt?:string|null;proofUrl?:string|null}>}
export const supplierList=(q:string,status:string,page:number)=>requestJson<{suppliers:SupplierListItem[];total:number}>(`/suppliers?${new URLSearchParams({q,status,page:String(page)})}`);
export const supplierDetail=(id:string)=>requestJson<Supplier>(`/suppliers/${encodeURIComponent(id)}`);
export const supplierHistory=(id:string,kind:string,page:number)=>requestJson<SupplierHistory>(`/suppliers/${encodeURIComponent(id)}/history?${new URLSearchParams({kind,page:String(page)})}`);
export const saveSupplier=(id:string|null,input:SupplierFields&{expectedRevision?:string;reason?:string},csrf:string,key:string)=>requestJson<Supplier>(id?`/suppliers/${encodeURIComponent(id)}`:'/suppliers',{method:id?'PATCH':'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
