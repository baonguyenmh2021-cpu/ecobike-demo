import {Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(ordered(JSON.parse(JSON.stringify(v))))).digest('hex');
@Injectable()
export class ReceiptDispositionRequestsService {
  // Read-only proof check on the caller's PO-locked transaction/snapshot.
  async completedProofOnClient(c:PoolClient,id:string,receiptId:string){
    const r=(await c.query(`SELECT *,created_at::text AS created,expires_at::text AS expires,decided_at::text AS decided FROM approval_requests WHERE id=$1 AND approval_type='RECEIPT_DISPOSITION' AND ref_type='goods_receipts' AND ref_id=$2`,[id,receiptId])).rows[0];
    if(!r||r.status!=='APPROVED'||r.approver_id===r.requested_by||r.requested_amount!==null)return false;
    const proof=async(action:string)=>(await c.query('SELECT user_id::text AS actor,after_json AS value FROM audit_logs WHERE action=$1 AND entity=$2 AND entity_id=$3 ORDER BY id LIMIT 1',[action,'approval_requests',id])).rows[0];
    const p=await proof('RECEIPT_DISPOSITION_PROPOSED'),d=await proof('RECEIPT_DISPOSITION_DECIDED'),e=await proof('RECEIPT_DISPOSITION_EXECUTED');
    if(!p||!d||!e)return false;
    return p.actor===String(r.requested_by)&&p.value?.requestedBy===p.actor&&p.value?.id===id&&p.value?.receiptId===receiptId&&hash(p.value?.package??null)===hash(r.request_payload)&&hash(p.value?.header??null)===hash({created:r.created,expires:r.expires,version:r.requested_version})
      &&d.actor===String(r.approver_id)&&d.value?.id===id&&d.value?.receiptId===receiptId&&d.value?.requestedBy===p.actor&&d.value?.decision==='APPROVED'&&d.value?.reason===r.reason&&d.value?.at===r.decided&&d.value?.packageHash===hash(r.request_payload)
      &&e.value?.packageHash===hash(r.request_payload)&&e.value?.result?.id===id&&e.value?.result?.receiptId===receiptId&&e.value?.result?.status==='EXECUTED'&&e.value?.result?.quantity===r.request_payload?.quantity&&e.value?.result?.kind===r.request_payload?.kind;
  }
  async create(c:PoolClient,receipt:string,actor:string,payload:unknown,reason:string){
    return (await c.query(`INSERT INTO approval_requests(approval_type,ref_type,ref_id,requested_by,status,reason,requested_version,request_payload)
      VALUES('RECEIPT_DISPOSITION','goods_receipts',$1,$2,'SUBMITTED',$3,1,$4::jsonb) RETURNING id::text AS id`,[receipt,actor,reason,JSON.stringify(payload)])).rows[0].id as string;
  }
  async decide(c:PoolClient,id:string,actor:string,decision:string,reason:string){
    await c.query('UPDATE approval_requests SET status=$2,approver_id=$3,reason=$4,decided_at=clock_timestamp() WHERE id=$1',[id,decision,actor,reason]);
  }
}
