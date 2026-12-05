import {BadRequestException,ConflictException,ForbiddenException,Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {UsersService} from '../users/users.service';
import {ADMIN_STATUS_LOCK_KEY} from '../users/users.repository';
import {RbacApprovalRequestsService} from '../approvals/rbac-approval-requests.service';
import {RBAC_GRAPH_LOCK_KEY} from './rbac.service';
import {graphHash,proofHash,readGraph} from './rbac-graph';
import {forbidOwnGain,normalizeIds,proposeGraph,type RbacActor} from './rbac-change.policy';
import {RbacApplyDto,RbacDecisionDto,RbacProposalDto} from './rbac-change.dto';

function reason(value:string){const r=typeof value==='string'?value.trim():'';if(r.length<5||r.length>500||/[\x00-\x1f\x7f]/.test(r))throw new BadRequestException('Lý do cần từ 5 đến 500 ký tự, không chứa ký tự điều khiển.');return r;}
@Injectable()
export class RbacChangeService {
 constructor(private readonly tx:TransactionService,private readonly sessions:SessionService,private readonly users:UsersService,private readonly requests:RbacApprovalRequestsService){}
 private async authorize(c:PoolClient,id:string,token:string|null,role?:'ADMIN'|'OWNER'):Promise<RbacActor>{
  await this.sessions.requirePermissionOnClient(c,token,id,'UC61');const actor=await this.users.rbacActorOnClient(c,id);
  if(!actor||actor.status!=='ACTIVE'||actor.isAbstract||actor.mustChangePassword||!['ADMIN','OWNER'].includes(actor.role)||role&&actor.role!==role)throw new ForbiddenException('Cần vai trò và quyền UC61 phù hợp với bước xử lý.');return actor as RbacActor;
 }
 private async audit(c:PoolClient,actor:string,id:string,action:string,data:unknown,auditId?:string){await c.query("INSERT INTO audit_logs(id,user_id,action,entity,entity_id,after_json) VALUES(COALESCE($5::bigint,nextval(pg_get_serial_sequence('audit_logs','id'))),$1,$2,'approval_requests',$3,$4::jsonb)",[actor,action,id,JSON.stringify(data),auditId??null]);}
 private async proof(c:PoolClient,id:string,action:string){return(await c.query('SELECT a.id::text AS id,a.user_id::text AS actor,a.after_json AS data FROM audit_logs a WHERE a.entity=\'approval_requests\' AND a.entity_id=$1 AND a.action=$2 ORDER BY a.id ASC LIMIT 1',[id,action])).rows[0];}
 private async original(c:PoolClient,r:any){
  const p=r.package,a=await this.proof(c,r.id,'RBAC_REQUESTED');
  if(!p||p.schemaVersion!==1||p.authority!=='OWNER'||p.approvalUseCase!=='UC61'||p.target?.id!==r.roleId||r.version!==1||!a||a.actor!==r.requestedBy||a.data?.packageHash!==proofHash(p)||a.data?.version!==r.version||a.data?.sourceRevision!==p.sourceRevision||a.data?.actorRole!=='ADMIN'||a.data?.permission!=='UC61')throw new ConflictException('Thiếu hoặc sai bằng chứng đề xuất gốc; không được áp dụng.');
  return p;
 }
 private decisionValid(r:any,p:any,a:any){return !!a&&a.actor===r.approverId&&a.actor!==r.requestedBy&&a.data?.actorRole==='OWNER'&&a.data?.permission==='UC61'&&a.data?.decision===r.status&&a.data?.reason===r.reason&&a.data?.version===r.version&&a.data?.sourceRevision===p.sourceRevision&&a.data?.packageHash===proofHash(p)&&a.data?.at===r.decidedAtExact;}
 private appliedValid(r:any,p:any,a:any){return !!a&&a.data?.packageHash===proofHash(p)&&a.data?.version===r.version&&a.data?.sourceRevision===p.sourceRevision&&a.data?.actorRole==='ADMIN'&&a.data?.permission==='UC61'&&a.data?.generation===a.id&&/^[a-f0-9]{64}$/.test(a.data?.revision??'');}
 private async operation(actor:string,token:string|null,key:string,kind:'PROPOSE'|'DECIDE'|'APPLY',payload:any,work:(c:PoolClient,a:RbacActor,accounts:RbacActor[])=>Promise<any>){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
  const operationKey='UC61:'+key.toLowerCase(),fingerprint=proofHash({actor,kind,payload});
  return this.tx.run(async c=>{
   await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[RBAC_GRAPH_LOCK_KEY]);
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[ADMIN_STATUS_LOCK_KEY]);
   const accounts=await this.users.lockForRbacOnClient(c) as RbacActor[],a=await this.authorize(c,actor,token,kind==='DECIDE'?'OWNER':'ADMIN');
   const prior=(await c.query("SELECT a.after_json FROM audit_logs a WHERE a.action='RBAC_OPERATION' AND a.after_json->>'operationKey'=$1 ORDER BY a.id ASC LIMIT 1",[operationKey])).rows[0]?.after_json;
   if(prior){if(prior.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã được dùng cho nội dung khác.');return prior.result;}
   const result=await work(c,a,accounts);await this.audit(c,actor,result.id,'RBAC_OPERATION',{operationKey,fingerprint,kind,result});return result;
  });
 }
 propose(actor:string,token:string|null,input:RbacProposalDto,key:string){
  const body={...input,roleId:normalizeIds([input.roleId])[0],permissionIds:normalizeIds(input.permissionIds),parentRoleIds:normalizeIds(input.parentRoleIds),reason:reason(input.reason)};
  return this.operation(actor,token,key,'PROPOSE',body,async(c,a)=>{
   const graph=await readGraph(c);if(graphHash(graph)!==body.expectedRevision)throw new ConflictException('Cấu hình quyền đã thay đổi; tải lại trước khi trình.');
   const plan=proposeGraph(graph,body.roleId,body.permissionIds,body.parentRoleIds);forbidOwnGain(plan,a);
   const target=graph.roles.find(r=>r.id===body.roleId)!,before={permissionIds:graph.grants.filter(g=>g.roleId===target.id).map(g=>g.permissionId),parentRoleIds:graph.inheritance.filter(e=>e.roleId===target.id).map(e=>e.parentRoleId)};
   const supersedes:string[]=[];const pack={supersedes,schemaVersion:1,authority:'OWNER',approvalUseCase:'UC61',target,before,permissionIds:body.permissionIds,parentRoleIds:body.parentRoleIds,sourceRevision:body.expectedRevision,proposerRoleId:a.roleId,reason:body.reason,permissionLabels:graph.permissions.filter(p=>[...before.permissionIds,...body.permissionIds].includes(p.id)),parentLabels:graph.roles.filter(r=>[...before.parentRoleIds,...body.parentRoleIds].includes(r.id))};
   const approved=(await c.query("SELECT a.id::text AS id FROM approval_requests a WHERE a.approval_type='RBAC_CHANGE' AND a.ref_type='roles' AND a.ref_id=$1 AND a.status='APPROVED' ORDER BY a.id",[target.id])).rows;
   for(const row of approved){const r=await this.requests.get(c,row.id),p=await this.original(c,r),applied=await this.proof(c,r.id,'RBAC_APPLIED');if(!this.decisionValid(r,p,await this.proof(c,r.id,'RBAC_DECIDED'))||applied&&!this.appliedValid(r,p,applied))throw new ConflictException('Bằng chứng lịch duyệt chưa hợp lệ.');if(!applied){if(p.sourceRevision===body.expectedRevision&&(!r.expiresAt||r.expiresAt>new Date()))throw new ConflictException('Vai trò còn gói đã duyệt còn hiệu lực.');supersedes.push(r.id);}}
   const id=await this.requests.create(c,actor,target.id,body.reason,pack,supersedes);await this.audit(c,actor,id,'RBAC_REQUESTED',{packageHash:proofHash(pack),sourceRevision:pack.sourceRevision,version:1,actorRole:'ADMIN',permission:'UC61'});return {id,status:'SUBMITTED',version:1,sourceRevision:pack.sourceRevision};
  });
 }
 decide(actor:string,token:string|null,id:string,input:RbacDecisionDto,key:string){
  const body={id,...input,reason:reason(input.reason)};
  return this.operation(actor,token,key,'DECIDE',body,async(c,a)=>{
   const r=await this.requests.get(c,id,true),p=await this.original(c,r);
   if(r.requestedBy===actor)throw new ForbiddenException('Không được tự duyệt.');
   if(r.status!=='SUBMITTED'||r.version!==body.expectedVersion||p.sourceRevision!==body.expectedRevision)throw new ConflictException('Yêu cầu hoặc phiên bản đã thay đổi.');
   if(body.decision==='APPROVED'){
    const graph=await readGraph(c);if(graphHash(graph)!==p.sourceRevision||r.expiresAt&&r.expiresAt<=new Date())throw new ConflictException('Nguồn đã thay đổi hoặc yêu cầu hết hạn; cần từ chối và trình lại.');
    const plan=proposeGraph(graph,r.roleId,p.permissionIds,p.parentRoleIds);forbidOwnGain(plan,a);
    const proposer=await this.users.rbacActorOnClient(c,r.requestedBy);if(!proposer||proposer.roleId!==p.proposerRoleId||proposer.role!=='ADMIN'||proposer.status!=='ACTIVE')throw new ConflictException('Người đề xuất không còn đúng thẩm quyền.');forbidOwnGain(plan,proposer as RbacActor);
   }
   const at=await this.requests.decide(c,id,actor,body.decision,body.reason,body.expectedVersion);
   await this.audit(c,actor,id,'RBAC_DECIDED',{packageHash:proofHash(p),version:r.version,sourceRevision:p.sourceRevision,decision:body.decision,reason:body.reason,actorRole:'OWNER',permission:'UC61',at});
   return {id,status:body.decision,version:r.version,sourceRevision:p.sourceRevision};
  });
 }
 apply(actor:string,token:string|null,input:RbacApplyDto,key:string){
  const body={...input,requestId:normalizeIds([input.requestId])[0],reason:reason(input.reason)};
  return this.operation(actor,token,key,'APPLY',body,async(c,a,accounts)=>{
   const r=await this.requests.get(c,body.requestId,true),p=await this.original(c,r),decision=await this.proof(c,r.id,'RBAC_DECIDED');
   if(r.status!=='APPROVED'||r.version!==body.expectedVersion||p.sourceRevision!==body.expectedRevision||!this.decisionValid(r,p,decision))throw new ConflictException('Thiếu phê duyệt độc lập đúng nội dung và phiên bản.');
   if(await this.proof(c,r.id,'RBAC_APPLIED'))throw new ConflictException('Yêu cầu đã được áp dụng.');
   const graph=await readGraph(c);if(graphHash(graph)!==p.sourceRevision||r.expiresAt&&r.expiresAt<=new Date())throw new ConflictException('Cấu hình nguồn đã đổi hoặc yêu cầu hết hạn; không áp dụng.');
   const plan=proposeGraph(graph,r.roleId,p.permissionIds,p.parentRoleIds),proposer=accounts.find(u=>u.id===r.requestedBy),owner=accounts.find(u=>u.id===r.approverId);
   if(!proposer||proposer.role!=='ADMIN'||proposer.roleId!==p.proposerRoleId||proposer.status!=='ACTIVE'||!owner||owner.role!=='OWNER'||owner.isAbstract||owner.status!=='ACTIVE'||owner.mustChangePassword||!plan.old.roles.find(r=>r.id===owner.roleId)?.effectivePermissions.some(p=>p.code==='UC61'))throw new ConflictException('Thẩm quyền gốc đã thay đổi.');
   for(const u of [a,proposer,owner])forbidOwnGain(plan,u);
   if(!accounts.some(u=>u.role==='ADMIN'&&!u.isAbstract&&u.status==='ACTIVE'&&!u.mustChangePassword))throw new ConflictException('Phải còn quản trị viên khả dụng.');
   const affected=accounts.filter(u=>plan.changedRoleIds.includes(u.roleId));if(affected.some(u=>u.isAbstract))throw new ConflictException('Tài khoản đang gán vai trò kỹ thuật; cần đối soát.');
   await c.query('DELETE FROM role_permissions WHERE role_id=$1',[r.roleId]);for(const permissionId of p.permissionIds)await c.query('INSERT INTO role_permissions(role_id,permission_id) VALUES($1,$2)',[r.roleId,permissionId]);
   await c.query('DELETE FROM role_inheritance WHERE role_id=$1',[r.roleId]);for(const parentId of p.parentRoleIds)await c.query('INSERT INTO role_inheritance(role_id,parent_role_id) VALUES($1,$2)',[r.roleId,parentId]);
   if(graphHash(await readGraph(c))!==graphHash(plan.after))throw new ConflictException('Kết quả cấu hình không khớp gói được duyệt.');
   await this.sessions.revokeForRbacChange(c,affected.map(u=>u.id));
   const generation=(await c.query("SELECT nextval(pg_get_serial_sequence('audit_logs','id'))::text AS id")).rows[0].id;
   const result={generation,id:r.id,status:'APPLIED',version:r.version,sourceRevision:p.sourceRevision,revision:graphHash({...plan.after,generation}),revokedAccounts:affected.length,reauthenticationRequired:affected.some(u=>u.id===actor)};
   await this.audit(c,actor,r.id,'RBAC_APPLIED',{...result,packageHash:proofHash(p),actorRole:'ADMIN',permission:'UC61',reason:body.reason,approverId:r.approverId,changedRoleIds:plan.changedRoleIds},generation);return result;
  });
 }
 read(actor:string,token:string|null,id?:string,page=1){return this.tx.run(async c=>{
  await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');const asOf=(await c.query('SELECT clock_timestamp() AS at')).rows[0].at,a=await this.authorize(c,actor,token);
  const ids=id?[{id}]:(await c.query("SELECT a.id::text AS id FROM approval_requests a WHERE a.approval_type='RBAC_CHANGE' AND a.ref_type='roles' ORDER BY a.id DESC LIMIT 20 OFFSET $1",[(page-1)*20])).rows,currentRevision=graphHash(await readGraph(c));
  const rows=[];for(const item of ids){const r=await this.requests.get(c,item.id);let valid=true;try{await this.original(c,r);}catch(e){if(e instanceof ConflictException)valid=false;else throw e;}if(valid&&['APPROVED','REJECTED'].includes(r.status)&&!this.decisionValid(r,r.package,await this.proof(c,r.id,'RBAC_DECIDED')))valid=false;const applied=await this.proof(c,r.id,'RBAC_APPLIED');if(applied&&(!valid||!this.appliedValid(r,r.package,applied)))valid=false;const sourceCurrent=valid&&r.package.sourceRevision===currentRevision,expired=!!r.expiresAt&&r.expiresAt<=new Date();rows.push({...r,package:valid?r.package:null,status:valid&&applied?'APPLIED':r.status,proofValid:valid,sourceCurrent,expired,canDecide:valid&&a.role==='OWNER'&&r.status==='SUBMITTED'&&r.requestedBy!==actor,canApply:valid&&sourceCurrent&&!expired&&a.role==='ADMIN'&&r.status==='APPROVED'&&!applied});}
  const total=(await c.query("SELECT count(*)::int AS n FROM approval_requests WHERE approval_type='RBAC_CHANGE' AND ref_type='roles'")).rows[0].n;
  return {rows,total,page,pageSize:20,asOf,actorRole:a.role};
 });}
}
