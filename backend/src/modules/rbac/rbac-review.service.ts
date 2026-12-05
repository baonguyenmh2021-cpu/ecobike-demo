import {ForbiddenException,Injectable} from '@nestjs/common';
import {createHash} from 'node:crypto';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {UsersService} from '../users/users.service';
import {reviewGraph,type ReviewRole,type ReviewPermission,type Inheritance,type Grant} from './rbac-review';

@Injectable()
export class RbacReviewService {
  constructor(private readonly tx:TransactionService,private readonly sessions:SessionService,private readonly users:UsersService){}
  read(actor:string,token:string|null){
    return this.tx.run(async c=>{
      await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const asOf=(await c.query('SELECT clock_timestamp() AS "asOf"')).rows[0].asOf;
      await this.sessions.requirePermissionOnClient(c,token,actor,'UC61');
      if(!await this.users.isAdministratorOnClient(c,actor))throw new ForbiddenException('Chỉ Quản trị viên có quyền UC61 được xem cấu hình phân quyền.');
      // Qualify native bigint columns; text projection aliases must not change ordering.
      const roles=(await c.query<ReviewRole>('SELECT r.id::text AS id,r.code,r.name,r.is_abstract AS "isAbstract" FROM roles r ORDER BY r.id')).rows;
      const permissions=(await c.query<ReviewPermission>('SELECT p.id::text AS id,p.code,p.module,p.action FROM permissions p ORDER BY p.id')).rows;
      const inheritance=(await c.query<Inheritance>('SELECT ri.role_id::text AS "roleId",ri.parent_role_id::text AS "parentRoleId" FROM role_inheritance ri ORDER BY ri.role_id,ri.parent_role_id')).rows;
      const grants=(await c.query<Grant>('SELECT rp.role_id::text AS "roleId",rp.permission_id::text AS "permissionId" FROM role_permissions rp ORDER BY rp.role_id,rp.permission_id')).rows;
      const revision=createHash('sha256').update(JSON.stringify({roles,permissions,inheritance,grants})).digest('hex');
      return {...reviewGraph(roles,permissions,inheritance,grants),revision,asOf,mode:'READ_ONLY' as const};
    });
  }
}
