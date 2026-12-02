import {requestJson} from '../../services/http-client';
export interface Shipment {id:string;shipmentType:'INBOUND'|'OUTBOUND';sourceId:string;sourceCode:string;carrierName:string;trackingCode:string;status:string;deliveredAt:string|null;codCollected:string|null;proofUrl:string|null;failureReason:string|null;}
export interface ShippingList {total:number;page:number;pageSize:number;shipments:Shipment[];carriers:Array<{id:string;name:string}>;}
export const getShipments=(page:number,status:string)=>requestJson<ShippingList>(`/shipments?page=${page}${status?`&status=${status}`:''}`);
export const createShipment=(input:{shipmentType:string;sourceId:string;carrierId:string;trackingCode:string},csrf:string,key:string)=>requestJson<{shipmentId:string;status:string}>('/shipments',{method:'POST',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
export const updateShipment=(id:string,input:{expectedStatus:string;status:string;proofUrl:string;failureReason?:string},csrf:string,key:string)=>requestJson<{shipmentId:string;status:string}>(`/shipments/${id}`,{method:'PATCH',headers:{'X-CSRF-Token':csrf,'Idempotency-Key':key},body:JSON.stringify(input)});
