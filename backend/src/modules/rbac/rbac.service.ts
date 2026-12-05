import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import type {PoolClient} from 'pg';
import {graphHash,readGraph} from './rbac-graph';
import {reviewGraph} from './rbac-review';
export const RBAC_GRAPH_LOCK_KEY='ecobike:rbac-graph';

@Injectable()
export class RbacService {
  constructor(private readonly database: DatabaseService) {}
  async staffRolesOnClient(c:PoolClient){
    const graph=await readGraph(c),review=reviewGraph(graph.roles,graph.permissions,graph.inheritance,graph.grants),base=graph.roles.find(r=>r.code==='ACCOUNT_USER');
    const roles=review.roles.map(r=>{
      const ancestors=graph.roles.filter(p=>r.ancestorRoleIds.includes(p.id)).map(p=>p.code);
      const restricted=['OWNER','ADMIN'].includes(r.code)||ancestors.some(code=>['OWNER','ADMIN'].includes(code))||r.effectivePermissions.some(p=>/^UC(?:5[4-9]|6[0-4])$/.test(p.code)||!/^UC(?:0[1-9]|[1-5][0-9]|6[0-4])$/.test(p.code));
      const reason=r.isAbstract||r.code==='CUSTOMER'||ancestors.includes('CUSTOMER')?'NOT_STAFF':restricted?'OWNER_APPROVAL_REQUIRED':r.affectedByCycle||!base?.isAbstract||!r.ancestorRoleIds.includes(base.id)||!['UC02','UC03'].every(code=>r.effectivePermissions.some(p=>p.code===code))?'INVALID_ROLE_FOUNDATION':null;
      const privilegedEligible=['OWNER','ADMIN'].includes(r.code)&&!r.isAbstract&&!r.affectedByCycle&&!!base?.isAbstract&&r.ancestorRoleIds.includes(base.id)&&!ancestors.includes('CUSTOMER')&&['UC02','UC03'].every(code=>r.effectivePermissions.some(p=>p.code===code))&&r.effectivePermissions.every(p=>/^UC(?:0[1-9]|[1-5][0-9]|6[0-4])$/.test(p.code));
      return {id:r.id,code:r.code,name:r.name,eligible:reason===null,privilegedEligible,reason};
    });
    return {roles,revision:graphHash(graph)};
  }

  async effectivePermissions(roleId: string,client?:PoolClient): Promise<string[]> {
    const sql=`
      WITH RECURSIVE inherited(role_id) AS (
        SELECT $1::bigint
        UNION
        SELECT ri.parent_role_id
        FROM role_inheritance ri JOIN inherited i ON i.role_id=ri.role_id
      )
      SELECT DISTINCT p.code
      FROM inherited i
      JOIN role_permissions rp ON rp.role_id=i.role_id
      JOIN permissions p ON p.id=rp.permission_id
      ORDER BY p.code
    `;
    const result=client?await client.query<{code:string}>(sql,[roleId]):await this.database.query<{code:string}>(sql,[roleId]);
    return result.rows.map((row) => row.code);
  }
}
