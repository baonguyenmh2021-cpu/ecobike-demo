import {Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';
@Injectable()
export class StockCountApprovalRequestsService {
 async create(c:PoolClient,id:string,actor:string,version:number,reason:string,pack:unknown){
  const r=await c.query(`INSERT INTO approval_requests(approval_type,ref_type,ref_id,requested_by,status,reason,requested_version,request_payload)
   VALUES ('STOCK_COUNT','stock_counts',$1,$2,'SUBMITTED',$3,$4,$5::jsonb) RETURNING id::text AS id`,[id,actor,reason,version,JSON.stringify({authority:'OWNER',approvalUseCase:'UC30',version,package:pack})]);
  return r.rows[0].id as string;
 }
}
