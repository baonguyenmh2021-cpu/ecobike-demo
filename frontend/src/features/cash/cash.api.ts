import { requestJson } from '../../services/http-client';
export interface CashLedger {
  total:number;inflow:string;outflow:string;net:string;page:number;pageSize:number;
  entries:Array<{id:string;direction:string;amount:string;occurredAt:string;account:string;
    sourceType:string;sourceId:string;status:string;reversalOfId:string|null;createdBy:string|null}>;
}
export function getCash(page:number,account:string,direction:string,from:string,to:string) {
  const q=new URLSearchParams({page:String(page)});
  for(const [key,value] of Object.entries({account,direction,from,to})) if(value)q.set(key,value);
  return requestJson<CashLedger>(`/cash?${q}`);
}
