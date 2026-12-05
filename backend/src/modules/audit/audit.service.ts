import {ForbiddenException,Injectable} from '@nestjs/common';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {UsersService} from '../users/users.service';
import {AUDIT_ACTIONS,AUDIT_ENTITIES} from './audit-metadata';
import type {AuditQuery} from './audit.query';

@Injectable()
export class AuditService {
  constructor(private readonly tx:TransactionService,private readonly sessions:SessionService,private readonly users:UsersService){}
  read(actor:string,token:string|null,filters:AuditQuery) {
    return this.tx.run(async c=>{
      await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const asOf=(await c.query('SELECT clock_timestamp() AS "asOf"')).rows[0].asOf;
      await this.sessions.requirePermissionOnClient(c,token,actor,'UC64');
      if(!await this.users.isAdministratorOnClient(c,actor))throw new ForbiddenException('Chỉ Quản trị viên có quyền UC64 được đọc nhật ký.');
      const values=[filters.from,filters.to,filters.actor||null,filters.action||null,filters.entity||null,filters.entityId||null];
      const source=`FROM audit_logs a WHERE a.occurred_at>=($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
        AND a.occurred_at<($2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
        AND ($3::bigint IS NULL OR a.user_id=$3) AND ($4::text IS NULL OR a.action=$4)
        AND ($5::text IS NULL OR a.entity=$5) AND ($6::bigint IS NULL OR a.entity_id=$6)`;
      const total=(await c.query<{total:number}>('SELECT count(*)::int AS total '+source,values)).rows[0].total;
      // No before_json/after_json contents or username are loaded into this reader.
      const rows=(await c.query(`SELECT a.id::text AS id,a.user_id::text AS "actorId",
        CASE WHEN a.action=ANY($7::text[]) THEN a.action END AS action,
        CASE WHEN a.entity=ANY($8::text[]) THEN a.entity END AS entity,a.entity_id::text AS "entityId",
        a.occurred_at AS "occurredAt",NOT(a.action=ANY($7::text[])) OR (a.entity IS NOT NULL AND NOT(a.entity=ANY($8::text[]))) AS "metadataRedacted",
        (a.before_json IS NOT NULL OR a.after_json IS NOT NULL) AS "payloadHidden"
        ${source} ORDER BY a.occurred_at DESC,a.id DESC LIMIT $9 OFFSET $10`,
        [...values,AUDIT_ACTIONS,AUDIT_ENTITIES,filters.limit,(filters.page-1)*filters.limit])).rows;
      return {rows,total,filters,asOf,timeZone:'Asia/Ho_Chi_Minh',redaction:'METADATA_ONLY',
        options:{actions:AUDIT_ACTIONS,entities:AUDIT_ENTITIES}};
    });
  }
}
