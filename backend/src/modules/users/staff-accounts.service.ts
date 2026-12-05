import {BadRequestException,ConflictException,ForbiddenException,Injectable} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {StaffCredentialsService} from '../auth/staff-credentials.service';
import {RBAC_GRAPH_LOCK_KEY,RbacService} from '../rbac/rbac.service';
import {EmployeesService} from '../employees/employees.service';
import {NotificationsService} from '../notifications/notifications.service';
import {ADMIN_STATUS_LOCK_KEY,UsersRepository} from './users.repository';
import {StaffAccountDto} from './staff-accounts.dto';
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
@Injectable()
export class StaffAccountsService {
 constructor(private readonly tx:TransactionService,private readonly sessions:SessionService,private readonly credentials:StaffCredentialsService,private readonly roles:RbacService,private readonly employees:EmployeesService,private readonly notifications:NotificationsService,private readonly users:UsersRepository){}
 private async authorize(c:PoolClient,actor:string,token:string|null){
  await this.sessions.requirePermissionOnClient(c,token,actor,'UC60');
  if(!await this.users.isAdministrator(c,actor))throw new ForbiddenException('Chỉ Admin có quyền UC60 được tạo tài khoản nhân sự.');
 }
 options(actor:string,token:string|null){return this.tx.run(async c=>{
  await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.authorize(c,actor,token);
  return {...await this.roles.staffRolesOnClient(c),credentialPolicy:await this.credentials.policy(c),privilegedApproval:'INDEPENDENT_OWNER_REQUIRED'};
 });}
 create(actor:string,token:string|null,input:StaffAccountDto,key:string){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
  const payload={username:input.username,email:input.email.trim().toLowerCase(),roleId:input.roleId,expectedRoleRevision:input.expectedRoleRevision,employeeCode:input.employeeCode.trim(),department:input.department.trim(),reason:input.reason.trim()};
  if(!payload.employeeCode||payload.reason.length<5||/[\x00-\x1f\x7f]/.test(payload.employeeCode+payload.department+payload.reason)||BigInt(payload.roleId)>9223372036854775807n)throw new BadRequestException('Thông tin nhân sự không hợp lệ.');
  const operationKey='UC60:'+key.toLowerCase(),fingerprint=digest({actor,payload});
  return this.tx.run(async c=>{
   await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);
   await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[RBAC_GRAPH_LOCK_KEY]);
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[ADMIN_STATUS_LOCK_KEY]);
   for(const k of ['register:email:'+payload.email,'register:user:'+payload.username.toLowerCase(),'employee:code:'+payload.employeeCode].sort())await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[k]);
   await this.users.lockAccounts(c,actor,actor);await this.authorize(c,actor,token);
   const prior=await this.users.staffCreation(c,operationKey);
   if(prior){if(prior.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng cho nội dung khác.');return prior.result;}
   const selection=await this.roles.staffRolesOnClient(c),role=selection.roles.find(r=>r.id===payload.roleId);
   if(selection.revision!==payload.expectedRoleRevision)throw new ConflictException('Danh sách quyền đã thay đổi; tải lại và kiểm tra vai trò.');
   if(!role)throw new BadRequestException('Không tìm thấy vai trò.');
   if(role.reason==='OWNER_APPROVAL_REQUIRED')throw new ForbiddenException('Tài khoản đặc quyền cần Owner duyệt độc lập. Trình gói đề xuất tài khoản đặc quyền.');
   if(!role.eligible)throw new BadRequestException('Vai trò không hợp lệ để tạo nhân viên trực tiếp.');
   if(await this.users.staffIdentityExists(c,payload))throw new ConflictException('Tên đăng nhập, email hoặc mã nhân viên đã được sử dụng.');
   const prepared=await this.credentials.prepare(c,payload.username);
   const user=await this.users.insertStaff(c,payload,prepared);
   const employee=await this.employees.provisionForStaffOnClient(c,actor,token,user.id,payload,operationKey);
   const invitationId=await this.notifications.enqueueStaffInvitationOnClient(c,user.id,payload.email,prepared.encryptedMessage,'staff-onboarding:'+user.id+':'+key.toLowerCase());
   const result={...user,role:role.code,employeeId:employee.id,employeeCode:employee.employeeCode,invitationId,deliveryAtCreation:'QUEUED',temporaryPasswordExpiresAt:prepared.expiresAt.toISOString()};
   await this.users.auditStaffCreation(c,actor,user.id,{operationKey,fingerprint,payload,result});return result;
  }).catch((e:unknown)=>{if((e as {code?:string}).code==='23505')throw new ConflictException('Tên đăng nhập, email hoặc mã nhân viên đã được sử dụng.');throw e;});
 }
}
