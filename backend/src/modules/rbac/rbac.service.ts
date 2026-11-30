import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

@Injectable()
export class RbacService {
  constructor(private readonly database: DatabaseService) {}

  async effectivePermissions(roleId: string): Promise<string[]> {
    const result = await this.database.query<{ code: string }>(`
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
    `, [roleId]);
    return result.rows.map((row) => row.code);
  }
}
