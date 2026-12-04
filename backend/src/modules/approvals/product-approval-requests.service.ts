import {ConflictException,Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';

@Injectable()
export class ProductApprovalRequestsService {
 async finalize(client:PoolClient,id:string,actor:string,decision:'APPROVED'|'REJECTED',reason:string){await client.query('UPDATE approval_requests SET status=$2,approver_id=$3,reason=$4,decided_at=clock_timestamp() WHERE id=$1',[id,decision,actor,reason]);}
 // Caller holds the product row lock; the frozen package is decided only by UC55/Owner.
 async create(client:PoolClient,input:{id:string;actor:string;version:number;price:string;reason:string;package:unknown;type?:'PRODUCT_ACTIVATION'|'PRODUCT_PRICE_CHANGE'|'PRODUCT_WARRANTY_CHANGE'}){
  if((await client.query("SELECT 1 FROM approval_requests a WHERE ref_type='products' AND ref_id=$1 AND (status IN ('DRAFT','SUBMITTED','PENDING') OR (approval_type='PRODUCT_WARRANTY_CHANGE' AND status='APPROVED' AND NOT EXISTS(SELECT 1 FROM audit_logs l WHERE l.action='PRODUCT_WARRANTY_CHANGE_APPLIED' AND l.after_json->>'approvalId'=a.id::text)))",[input.id])).rowCount)throw new ConflictException('SKU đã có đề xuất đang chờ duyệt.');
  const row=(await client.query(`INSERT INTO approval_requests(approval_type,ref_type,ref_id,requested_by,requested_amount,status,reason,requested_version,request_payload)
   VALUES ($7,'products',$1,$2,$3,'SUBMITTED',$4,$5,$6::jsonb) RETURNING id::text AS id`,[input.id,input.actor,input.price,input.reason,input.version,JSON.stringify({approvalUseCase:'UC55',authority:'OWNER',version:input.version,package:input.package}),input.type??'PRODUCT_ACTIVATION'])).rows[0];
  return row.id as string;
 }
}
