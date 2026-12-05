import {Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';

export type Account = {id:string; username:string; roleId:string; role:string; status:string};
export const ADMIN_STATUS_LOCK_KEY = 'ecobike:active-admin-accounts';
const accountColumns = 'u.id::text AS id,u.username,u.role_id::text AS "roleId",r.code AS role,u.status';

@Injectable()
export class UsersRepository {
  async lockStaffActors(c:PoolClient,ids:string[]){await c.query('SELECT u.id FROM users u WHERE u.id=ANY($1::bigint[]) ORDER BY u.id FOR UPDATE OF u',[ids]);}
  async staffCreation(c:PoolClient,key:string){return(await c.query("SELECT a.after_json FROM audit_logs a WHERE a.entity='users' AND a.action='STAFF_ACCOUNT_CREATED' AND a.after_json->>'operationKey'=$1 ORDER BY a.id DESC LIMIT 1",[key])).rows[0]?.after_json;}
  async staffIdentityExists(c:PoolClient,p:{username:string;email:string;employeeCode:string}){return(await c.query("SELECT EXISTS(SELECT 1 FROM users WHERE lower(username)=lower($1) OR lower(email)=lower($2)) OR EXISTS(SELECT 1 FROM employees WHERE employee_code=$3) AS used",[p.username,p.email,p.employeeCode])).rows[0].used as boolean;}
  async insertStaff(c:PoolClient,p:{username:string;email:string;roleId:string},credential:{passwordHash:string;expiresAt:Date}){
    return(await c.query(`INSERT INTO users(username,email,role_id,status,password_hash,must_change_password,temporary_password_expires_at) VALUES($1,$2,$3,'ACTIVE',$4,true,$5) RETURNING id::text AS id,username,role_id::text AS "roleId",status,must_change_password AS "mustChangePassword"`,[p.username,p.email,p.roleId,credential.passwordHash,credential.expiresAt])).rows[0];
  }
  async auditStaffCreation(c:PoolClient,actor:string,id:string,after:unknown){await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'STAFF_ACCOUNT_CREATED','users',$2,$3::jsonb)",[actor,id,JSON.stringify(after)]);}
  async rbacActor(c:PoolClient,id:string){
    return (await c.query(`SELECT u.id::text AS id,u.role_id::text AS "roleId",r.code AS role,r.is_abstract AS "isAbstract",u.status,u.must_change_password AS "mustChangePassword" FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1`,[id])).rows[0];
  }
  async lockForRbac(c:PoolClient){
    return (await c.query(`SELECT u.id::text AS id,u.role_id::text AS "roleId",r.code AS role,r.is_abstract AS "isAbstract",u.status,u.must_change_password AS "mustChangePassword" FROM users u JOIN roles r ON r.id=u.role_id ORDER BY u.id FOR UPDATE OF u`)).rows;
  }
  async isAdministrator(c:PoolClient,id:string) {
    return (await c.query<{allowed:boolean}>(`SELECT EXISTS(SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id
      WHERE u.id=$1 AND u.status='ACTIVE' AND r.code='ADMIN' AND NOT r.is_abstract) AS allowed`,[id])).rows[0].allowed;
  }
  async lockAccounts(c:PoolClient,actor:string,target:string) {
    // Native bigint order is shared with UC46 and authentication user locks.
    await c.query('SELECT u.id FROM users u WHERE u.id=$1 OR u.id=$2 ORDER BY u.id FOR UPDATE OF u',[actor,target]);
  }
  async account(c:PoolClient,id:string):Promise<Account|undefined> {
    return (await c.query<Account>(`SELECT ${accountColumns} FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1`,[id])).rows[0];
  }
  async otherActiveAdmins(c:PoolClient,id:string) {
    return (await c.query<{count:number}>(`SELECT count(*)::int AS count FROM users u JOIN roles r ON r.id=u.role_id
      WHERE r.code='ADMIN' AND NOT r.is_abstract AND u.status='ACTIVE' AND u.id<>$1`,[id])).rows[0].count;
  }
  async latestMarker(c:PoolClient,id:string) {
    return (await c.query<{key:string}>(`SELECT a.after_json->>'operationKey' AS key FROM audit_logs a
      WHERE a.entity='users' AND a.entity_id=$1 AND a.action='ACCOUNT_STATUS_CHANGED' ORDER BY a.id DESC LIMIT 1`,[id])).rows[0]?.key??'';
  }
  async previous(c:PoolClient,key:string) {
    return (await c.query(`SELECT a.after_json FROM audit_logs a WHERE a.action='ACCOUNT_STATUS_CHANGED'
      AND a.entity='users' AND a.after_json->>'operationKey'=$1 ORDER BY a.id DESC LIMIT 1`,[key])).rows[0]?.after_json;
  }
  async workingProfile(c:PoolClient,id:string) {
    return (await c.query('SELECT e.employee_code AS "employeeCode",e.status AS "workingStatus" FROM employees e WHERE e.user_id=$1',[id])).rows[0]??null;
  }
  async list(c:PoolClient,q:string,status:string,page:number) {
    const from=`FROM users u JOIN roles r ON r.id=u.role_id LEFT JOIN employees e ON e.user_id=u.id
      WHERE strpos(lower(u.username||' '||COALESCE(e.employee_code,'')),lower($1))>0 AND ($2::text='' OR u.status=$2)`;
    const total=(await c.query<{total:number}>('SELECT count(*)::int AS total '+from,[q,status])).rows[0].total;
    const rows=(await c.query(`SELECT ${accountColumns},e.employee_code AS "employeeCode",e.status AS "workingStatus"
      ${from} ORDER BY u.id DESC LIMIT 20 OFFSET $3`,[q,status,(page-1)*20])).rows;
    return {rows,total,page,pageSize:20};
  }
  async setStatus(c:PoolClient,id:string,status:'ACTIVE'|'LOCKED') {
    await c.query('UPDATE users SET status=$2 WHERE id=$1',[id,status]);
  }
  async audit(c:PoolClient,actor:string,id:string,before:unknown,after:unknown) {
    await c.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json)
      VALUES ($1,'ACCOUNT_STATUS_CHANGED','users',$2,$3::jsonb,$4::jsonb)`,[actor,id,JSON.stringify(before),JSON.stringify(after)]);
  }
}
