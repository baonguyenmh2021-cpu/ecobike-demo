import {Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';
@Injectable()
export class ReceiptDispositionRequestsService {
  async create(c:PoolClient,receipt:string,actor:string,payload:unknown,reason:string){
    return (await c.query(`INSERT INTO approval_requests(approval_type,ref_type,ref_id,requested_by,status,reason,requested_version,request_payload)
      VALUES('RECEIPT_DISPOSITION','goods_receipts',$1,$2,'SUBMITTED',$3,1,$4::jsonb) RETURNING id::text AS id`,[receipt,actor,reason,JSON.stringify(payload)])).rows[0].id as string;
  }
  async decide(c:PoolClient,id:string,actor:string,decision:string,reason:string){
    await c.query('UPDATE approval_requests SET status=$2,approver_id=$3,reason=$4,decided_at=clock_timestamp() WHERE id=$1',[id,decision,actor,reason]);
  }
}
