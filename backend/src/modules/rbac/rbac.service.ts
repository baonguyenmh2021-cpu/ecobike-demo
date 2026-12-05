import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import type {PoolClient} from 'pg';
export const RBAC_GRAPH_LOCK_KEY='ecobike:rbac-graph';

@Injectable()
export class RbacService {
  constructor(private readonly database: DatabaseService) {}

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
