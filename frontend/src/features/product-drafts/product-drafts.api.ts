import {requestJson} from '../../services/http-client';
export interface BicycleSpecs {frameMaterial:string|null;gearCount:number|null;brakeType:string|null;frameSize:string|null;wheelSizeIn:string|null}
export interface ElectricSpecs {batteryType:string|null;voltage:string|null;capacity:string|null;motorPower:number|null;rangeKm:string|null;requiresPlate:boolean|null}
export interface DraftInput {sku:string;name:string;productKind:'VEHICLE'|'ACCESSORY';categoryId:string;brandId:string|null;vehicleTypeId:string|null;description:string;color:string;bicycleSpecs:BicycleSpecs|null;electricSpecs:ElectricSpecs|null}
export interface ProductDraft extends DraftInput {id:string;version:number;status:string;technicalType:string|null;category:string;listPrice:string;warrantyMonths:number|null;batteryWarrantyMonths:number|null;warrantyPolicyVersion:string|null;images:Array<{id:string;imageUrl:string;altText:string;isPrimary:boolean;sortOrder:number}>;approval:{id:string;status:string;approvalType?:string;approvalUseCase:string|null;proposedPrice:string|null;effectiveAt:string|null;warrantyPolicyVersion:string|null}|null}
export interface DraftOptions {categories:Array<{id:string;name:string;parentId:string|null}>;brands:Array<{id:string;name:string}>;vehicleTypes:Array<{id:string;code:string;name:string}>}
export const draftOptions=()=>requestJson<DraftOptions>('/staff/products/options');
export const draftList=(q:string,status:string,page:number)=>requestJson<{total:number;products:Array<{id:string;sku:string;name:string;productKind:string;status:string;version:number}>}>(`/staff/products?${new URLSearchParams({q,status,page:String(page)})}`);
export const draftDetail=(id:string)=>requestJson<ProductDraft>(`/staff/products/${encodeURIComponent(id)}`);
export const saveDraft=(id:string|null,input:DraftInput&{expectedVersion?:number;reason?:string},csrf:string,key:string)=>requestJson<ProductDraft>(id?`/staff/products/${encodeURIComponent(id)}`:'/staff/products',{method:id?'PATCH':'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export const addDraftImage=(id:string,input:{expectedVersion:number;imageUrl:string;altText:string;isPrimary:boolean},csrf:string,key:string)=>requestJson<ProductDraft>(`/staff/products/${encodeURIComponent(id)}/images`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export const removeDraftImage=(id:string,imageId:string,expectedVersion:number,csrf:string,key:string)=>requestJson<ProductDraft>(`/staff/products/${encodeURIComponent(id)}/images/${encodeURIComponent(imageId)}`,{method:'DELETE',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify({expectedVersion})});

export interface ActivationProposal {expectedVersion:number;proposedPrice:string;effectiveAt:string;warrantyPolicyVersion?:string;newWarrantyPolicy?:NewWarrantyPolicy;imagesMatchSku:boolean;reason:string}
export interface WarrantyOption {versionCode:string;vehicleMonths:number;batteryMonths:number|null;motorMonths:number|null;terms:unknown;effectiveAt:string}
export const draftPolicies=()=>requestJson<{policies:WarrantyOption[]}>('/staff/products/warranty-policies');
export const submitDraft=(id:string,input:ActivationProposal,csrf:string,key:string)=>requestJson<ProductDraft>(`/staff/products/${encodeURIComponent(id)}/submit`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});

export const submitPriceProposal=(id:string,input:{expectedVersion:number;proposedPrice:string;effectiveAt:string;reason:string},csrf:string,key:string)=>requestJson<ProductDraft>(`/staff/products/${encodeURIComponent(id)}/price-proposals`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});

export interface NewWarrantyPolicy {versionCode:string;vehicleMonths:number;batteryMonths:number|null;motorMonths:number|null;terms:string;maintenanceSchedule:string|null}

export const submitWarrantyProposal=(id:string,input:{expectedVersion:number;effectiveAt:string;reason:string;warrantyPolicyVersion?:string;newWarrantyPolicy?:NewWarrantyPolicy},csrf:string,key:string)=>requestJson<ProductDraft>(`/staff/products/${encodeURIComponent(id)}/warranty-proposals`,{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
