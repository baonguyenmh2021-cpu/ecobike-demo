import {ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {PoolClient} from 'pg';
@Injectable()
export class RbacApprovalRequestsService {
 async get(c:PoolClient,id:string,lock=false){
  const r=(await c.query(`SELECT a.id::text AS id,a.ref_id::text AS "roleId",a.requested_by::text AS "requestedBy",a.approver_id::text AS "approverId",a.status,a.reason,a.requested_version AS version,a.request_payload AS package,a.decided_at AS "decidedAt",to_char(a.decided_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "decidedAtExact",a.created_at AS "createdAt",a.expires_at AS "expiresAt" FROM approval_requests a WHERE a.id=$1 AND a.approval_type='RBAC_CHANGE' AND a.ref_type='roles'${lock?' FOR UPDATE OF a':''}`,[id])).rows[0];
  if(!r)throw new NotFoundException('Không tìm thấy yêu cầu thay đổi quyền.');return r;
 }
 async create(c:PoolClient,actor:string,roleId:string,reason:string,pack:unknown,supersedes:string[]=[]){
  if((await c.query("SELECT 1 FROM approval_requests a WHERE a.approval_type='RBAC_CHANGE' AND a.ref_type='roles' AND a.ref_id=$1 AND NOT(a.id=ANY($2::bigint[])) AND (a.status='SUBMITTED' OR (a.status='APPROVED' AND NOT EXISTS(SELECT 1 FROM audit_logs l WHERE l.action='RBAC_APPLIED' AND l.entity='approval_requests' AND l.entity_id=a.id)))",[roleId,supersedes])).rowCount)throw new ConflictException('Vai trò còn yêu cầu chờ duyệt hoặc chờ áp dụng.');
  return(await c.query(`INSERT INTO approval_requests(approval_type,ref_type,ref_id,requested_by,status,reason,requested_version,request_payload) VALUES('RBAC_CHANGE','roles',$1,$2,'SUBMITTED',$3,1,$4::jsonb) RETURNING id::text AS id`,[roleId,actor,reason,JSON.stringify(pack)])).rows[0].id as string;
 }
 async decide(c:PoolClient,id:string,actor:string,decision:string,reason:string,version:number){
  const r=await c.query("UPDATE approval_requests SET status=$3,approver_id=$2,reason=$4,decided_at=clock_timestamp() WHERE id=$1 AND approval_type='RBAC_CHANGE' AND status='SUBMITTED' AND requested_version=$5 RETURNING to_char(decided_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS at",[id,actor,decision,reason,version]);
  if(r.rowCount!==1)throw new ConflictException('Yêu cầu đã thay đổi.');return r.rows[0].at;
 }
}
