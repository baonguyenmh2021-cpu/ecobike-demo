import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException,Controller,Get,Post,Header,Headers,Param,Body,Req,UseGuards} from '@nestjs/common';
import {IsString,Matches,MinLength,MaxLength} from 'class-validator';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from './session.service';
import {SessionGuard} from './session.guard';
import {PermissionGuard} from './permission.guard';
import {Permissions} from './permissions.decorator';
import {StaffCredentialsService} from './staff-credentials.service';
import {AuthRepository} from './auth.repository';
import {RBAC_GRAPH_LOCK_KEY,RbacService} from '../rbac/rbac.service';
import {NotificationsService} from '../notifications/notifications.service';
import {purchaseId} from '../procurement/procurement.service';
export class AdminResetDto {
 @IsString() @Matches(/^[a-f0-9]{64}$/) expectedRevision!:string;
 @IsString() @MinLength(5) @MaxLength(500) reason!:string;
}
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
@Injectable()
export class StaffResetService {
 constructor(private readonly tx:TransactionService,private readonly sessions:SessionService,private readonly credentials:StaffCredentialsService,private readonly repository:AuthRepository,private readonly roles:RbacService,private readonly notifications:NotificationsService){}
 private async authorize(c:PoolClient,actor:string,token:string|null){await this.sessions.requirePermissionOnClient(c,token,actor,'UC63');if(!(await c.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1 AND u.status='ACTIVE' AND NOT u.must_change_password AND r.code='ADMIN' AND NOT r.is_abstract",[actor])).rowCount)throw new ForbiddenException('Cần Admin đang hoạt động với phiên đầy đủ và quyền UC63.');}
 private async target(c:PoolClient,actor:string,id:string){
  const row=(await c.query(`SELECT u.id::text AS id,u.username,u.email,u.role_id::text AS "roleId",u.status,u.must_change_password AS "mustChangePassword",u.temporary_password_expires_at AS "expiresAt",u.password_changed_at AS "changedAt",u.password_hash AS "credentialMarker",(SELECT a.id::text FROM audit_logs a WHERE a.entity='users' AND a.entity_id=u.id AND a.action='STAFF_PASSWORD_RESET' ORDER BY a.id DESC LIMIT 1) AS marker FROM users u WHERE u.id=$1`,[id])).rows[0];if(!row)throw new NotFoundException('Không tìm thấy tài khoản.');
  const graph=await this.roles.staffRolesOnClient(c),role=graph.roles.find(r=>r.id===row.roleId),eligible=id!==actor&&!!role?.eligible&&['ACTIVE','LOCKED'].includes(row.status)&&typeof row.email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email);
  return {id:row.id,username:row.username,email:eligible?row.email:null,role:role?.code??'',status:row.status,eligible,revision:hash({row,graph:graph.revision})};
 }
 read(actor:string,token:string|null,id:string){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.authorize(c,actor,token);return this.target(c,actor,id);});}
 reset(actor:string,token:string|null,id:string,input:AdminResetDto,key:string){
  const reason=input.reason.trim();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)||reason.length<5||reason.length>500||/[\x00-\x1f\x7f]/.test(reason))throw new BadRequestException('Cần khóa UUID và lý do hợp lệ.');
  const operationKey='UC63:'+key.toLowerCase(),payload={id,reason,expectedRevision:input.expectedRevision},fingerprint=hash({actor,payload});
  return this.tx.run(async c=>{
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[RBAC_GRAPH_LOCK_KEY]);await c.query("SELECT pg_advisory_xact_lock(hashtextextended('ecobike:active-admin-accounts',0))");await c.query('SELECT u.id FROM users u WHERE u.id=$1 OR u.id=$2 ORDER BY u.id FOR UPDATE OF u',[actor,id]);await this.authorize(c,actor,token);
   const prior=(await c.query("SELECT a.after_json FROM audit_logs a WHERE a.action='STAFF_PASSWORD_RESET' AND a.entity='users' AND a.after_json->>'operationKey'=$1 ORDER BY a.id ASC LIMIT 1",[operationKey])).rows[0]?.after_json;
   if(prior){if(prior.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng cho ý định khác.');const r=prior.result;return {id:r.id,status:r.status,mustChangePassword:true,temporaryPasswordExpiresAt:r.temporaryPasswordExpiresAt,invitationId:r.invitationId,deliveryAtReset:'QUEUED'};}
   const target=await this.target(c,actor,id);if(!target.eligible)throw new ForbiddenException('Đích được bảo vệ hoặc chưa có email hợp lệ. Chưa hỗ trợ reset Owner/Admin, vai trò đặc quyền, khách hàng hoặc chính mình.');if(target.revision!==input.expectedRevision)throw new ConflictException('Tài khoản hoặc quyền đã thay đổi; tải lại trước khi reset.');
   const prepared=await this.credentials.prepare(c,target.username);await this.sessions.requirePermissionOnClient(c,token,actor,'UC63');await this.repository.resetStaffCredential(c,id,prepared.passwordHash,prepared.expiresAt);const invitationId=await this.notifications.enqueueStaffInvitationOnClient(c,id,target.email!,prepared.encryptedMessage,'staff-reset:'+id+':'+key.toLowerCase());
   const result={id,status:target.status,mustChangePassword:true,temporaryPasswordExpiresAt:prepared.expiresAt.toISOString(),invitationId,deliveryAtReset:'QUEUED'};await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'STAFF_PASSWORD_RESET','users',$2,$3::jsonb)",[actor,id,JSON.stringify({operationKey,fingerprint,payload,result})]);return result;
  });
 }
}
type Request={auth:{user:{id:string}}};
@Controller('admin/staff-password-resets') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC63')
export class StaffResetController {
 constructor(private readonly reset:StaffResetService,private readonly sessions:SessionService){}
 @Get(':id') @Header('Cache-Control','private, no-store') read(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Param('id') id:string){return this.reset.read(r.auth.user.id,this.sessions.tokenFromCookie(cookie),purchaseId(id));}
 @Post(':id') @Header('Cache-Control','private, no-store') apply(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Param('id') id:string,@Body() body:AdminResetDto){const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.reset.reset(r.auth.user.id,token,purchaseId(id),body,key);}
}
