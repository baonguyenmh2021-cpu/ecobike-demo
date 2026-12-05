import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {RBAC_GRAPH_LOCK_KEY} from '../rbac/rbac.service';
import {CreateEmployeeDto,EmployeeFieldsDto,UpdateEmployeeDto} from './employees.dto';
type Employee={id:string;userId:string;employeeCode:string;department:string|null;status:string};
const projection='e.id::text AS id,e.user_id::text AS "userId",e.employee_code AS "employeeCode",e.department,e.status';
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
@Injectable()
export class EmployeesService{
 constructor(private readonly tx:TransactionService,private readonly sessions:SessionService){}
 async provisionForStaffOnClient(c:PoolClient,actor:string,token:string|null,userId:string,input:{employeeCode:string;department:string},operationKey:string){
  await this.sessions.requirePermissionOnClient(c,token,actor,'UC60');
  if(!(await c.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1 AND u.status='ACTIVE' AND r.code='ADMIN' AND NOT r.is_abstract",[actor])).rowCount)throw new ForbiddenException('Cần Admin có quyền tạo nhân sự.');
  const fields=this.fields({...input,status:'ACTIVE'}),saved=(await c.query<Employee>(`INSERT INTO employees AS e(user_id,employee_code,department,status) VALUES($1,$2,$3,'ACTIVE') RETURNING ${projection}`,[userId,fields.employeeCode,fields.department||null])).rows[0];
  const payload={sourceUseCase:'UC60',userId,...fields},result={...saved,revision:hash({row:saved,key:operationKey})};
  await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'EMPLOYEE_OPERATION','employees',$2,$3::jsonb)",[actor,saved.id,JSON.stringify({operationKey,fingerprint:hash({actor,payload}),payload,result})]);return result;
 }
 private async authorize(client:PoolClient,actor:string,token:string|null){
  await this.sessions.requirePermissionOnClient(client,token,actor,'UC46');
  if(!(await client.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE'",[actor])).rowCount)throw new ForbiddenException('Nhân viên thực hiện không còn hoạt động.');
 }
 private async read<T>(actor:string,token:string|null,work:(c:PoolClient)=>Promise<T>){
  return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.authorize(c,actor,token);return work(c);});
 }
 async list(actor:string,token:string|null,q:string,status:string,page:number){return this.read(actor,token,async c=>{
  const params=[q,status,(page-1)*20];
  const matches=`FROM employees e JOIN users u ON u.id=e.user_id WHERE strpos(lower(e.employee_code||' '||COALESCE(e.department,'')||' '||u.username),lower($1))>0 AND ($2::text='' OR e.status=$2)`;
  const total=(await c.query('SELECT count(*)::int AS total '+matches,params.slice(0,2))).rows[0].total;
  const rows=(await c.query(`SELECT ${projection},u.username,u.status AS "accountStatus",(e.status='INACTIVE' AND u.status='ACTIVE') AS "accountLockPending" ${matches} ORDER BY e.id DESC LIMIT 20 OFFSET $3`,params)).rows;
  return {rows,total,page,pageSize:20};
 });}
 async candidates(actor:string,token:string|null,q:string,page:number){return this.read(actor,token,async c=>{
  const where=`FROM users u JOIN roles r ON r.id=u.role_id WHERE NOT r.is_abstract AND r.code NOT IN ('CUSTOMER','ACCOUNT_USER') AND u.status IN ('ACTIVE','LOCKED') AND NOT EXISTS(SELECT 1 FROM employees e WHERE e.user_id=u.id) AND strpos(lower(u.username),lower($1))>0`;
  return {total:(await c.query('SELECT count(*)::int AS total '+where,[q])).rows[0].total,
   rows:(await c.query(`SELECT u.id::text AS id,u.username,u.status AS "accountStatus",r.code AS role ${where} ORDER BY u.id DESC LIMIT 20 OFFSET $2`,[q,(page-1)*20])).rows,page,pageSize:20};
 });}
 private async load(c:PoolClient,id:string){
  const row=(await c.query<Employee>(`SELECT ${projection} FROM employees e WHERE e.id=$1`,[id])).rows[0];if(!row)throw new NotFoundException('Không tìm thấy nhân viên.');
  const prior=(await c.query("SELECT a.after_json->>'operationKey' AS key FROM audit_logs a WHERE a.action='EMPLOYEE_OPERATION' AND a.entity='employees' AND a.entity_id=$1 ORDER BY a.id DESC LIMIT 1",[id])).rows[0];
  return {...row,revision:hash({row,key:prior?.key??''})};
 }
 async detail(actor:string,token:string|null,id:string){return this.read(actor,token,async c=>{
  const employee=await this.load(c,id),account=(await c.query('SELECT u.username,u.status AS "accountStatus",r.code AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1',[employee.userId])).rows[0];
  return {...employee,...account,accountLockPending:employee.status==='INACTIVE'&&account.accountStatus==='ACTIVE'};
 });}
 private fields(input:EmployeeFieldsDto){
  if(typeof input.employeeCode!=='string'||typeof input.department!=='string'||input.employeeCode.length>50||input.department.length>80||!['ACTIVE','INACTIVE'].includes(input.status))throw new BadRequestException('Trường hồ sơ không hợp lệ.');
  const employeeCode=input.employeeCode.trim(),department=input.department.trim();
  if(!employeeCode||/[\x00-\x1f\x7f]/.test(employeeCode+department))throw new BadRequestException('Mã/bộ phận không được chứa ký tự điều khiển hoặc mã rỗng.');
  return {employeeCode,department,status:input.status};
 }
 async save(actor:string,token:string|null,input:CreateEmployeeDto|UpdateEmployeeDto,key:string,id:string|null){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
  const fields=this.fields(input),edit=id?input as UpdateEmployeeDto:null,reason=edit?.reason.trim();
  if(edit&&(!reason||reason.length<5||/[\x00-\x1f\x7f]/.test(reason)))throw new BadRequestException('Cần lý do thay đổi hợp lệ.');
  const userId=id?null:(input as CreateEmployeeDto).userId;
  if(userId&&BigInt(userId)>9223372036854775807n)throw new BadRequestException('Mã tài khoản không hợp lệ.');
  const payload={id,userId,...fields,...(edit?{expectedRevision:edit.expectedRevision,reason}:{})},operationKey='UC46:'+key.toLowerCase(),fingerprint=hash({actor,payload});
  try{return await this.tx.run(async c=>{
   await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);
   await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[RBAC_GRAPH_LOCK_KEY]);
   await c.query(`SELECT u.id FROM users u WHERE u.id=$1 OR u.id=COALESCE($2::bigint,(SELECT e.user_id FROM employees e WHERE e.id=$3)) ORDER BY u.id FOR SHARE OF u`,[actor,userId,id]);
   await c.query('SELECT e.id FROM employees e WHERE e.user_id=$1 OR e.id=$2 ORDER BY e.id FOR UPDATE',[actor,id]);
   await this.authorize(c,actor,token);
   const prior=(await c.query("SELECT a.after_json FROM audit_logs a WHERE a.action='EMPLOYEE_OPERATION' AND a.after_json->>'operationKey'=$1 ORDER BY a.id DESC LIMIT 1",[operationKey])).rows[0];
   if(prior){if(prior.after_json.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng cho dữ liệu khác.');return prior.after_json.result;}
   const before=id?await this.load(c,id):null;
   if(before&&before.revision!==edit!.expectedRevision)throw new ConflictException('Hồ sơ đã thay đổi; tải lại trước khi sửa.');
   if(before&&before.employeeCode===fields.employeeCode&&(before.department??'')===fields.department&&before.status===fields.status)throw new ConflictException('Chưa có thay đổi để lưu.');
   if(!id){
    const target=(await c.query("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1 AND u.status IN ('ACTIVE','LOCKED') AND NOT r.is_abstract AND r.code NOT IN ('CUSTOMER','ACCOUNT_USER')",[userId])).rows[0];
    if(!target)throw new BadRequestException('Cần tài khoản nhân sự hiện có; tạo tài khoản qua UC60.');
   }
   const saved=(await c.query<Employee>(id?`UPDATE employees e SET employee_code=$2,department=$3,status=$4 WHERE e.id=$1 RETURNING ${projection}`:
    `INSERT INTO employees AS e(user_id,employee_code,department,status) VALUES ($1,$2,$3,$4) RETURNING ${projection}`,[id??userId,fields.employeeCode,fields.department||null,fields.status])).rows[0];
   const result={...saved,revision:hash({row:saved,key:operationKey})};
   await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json) VALUES ($1,'EMPLOYEE_OPERATION','employees',$2,$3::jsonb,$4::jsonb)",[actor,saved.id,JSON.stringify(before),JSON.stringify({operationKey,fingerprint,payload,result})]);
   return result;
  });}catch(e){if((e as {code?:string}).code==='23505')throw new ConflictException('Mã nhân viên hoặc tài khoản đã có hồ sơ.');throw e;}
 }
}
