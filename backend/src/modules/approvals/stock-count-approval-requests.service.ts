import {ConflictException,Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';
@Injectable()
export class StockCountApprovalRequestsService {
 async finalize(c:PoolClient,id:string,actor:string,version:number,decision:'APPROVED'|'REJECTED',reason:string){
  const r=await c.query("UPDATE approval_requests SET status=$3,approver_id=$2,reason=$4,decided_at=clock_timestamp() WHERE id=$1 AND approval_type='STOCK_COUNT' AND ref_type='stock_counts' AND status='SUBMITTED' AND requested_version=$5 RETURNING decided_at AS at",[id,actor,decision,reason,version]);
  if(r.rowCount!==1)throw new ConflictException('Yêu cầu duyệt kiểm kê đã thay đổi.');return r.rows[0].at;
 }
 async create(c:PoolClient,id:string,actor:string,version:number,reason:string,pack:unknown){
  const r=await c.query(`INSERT INTO approval_requests(approval_type,ref_type,ref_id,requested_by,status,reason,requested_version,request_payload)
   VALUES ('STOCK_COUNT','stock_counts',$1,$2,'SUBMITTED',$3,$4,$5::jsonb) RETURNING id::text AS id`,[id,actor,reason,version,JSON.stringify({authority:'OWNER',approvalUseCase:'UC30',version,package:pack})]);
  return r.rows[0].id as string;
 }
}
