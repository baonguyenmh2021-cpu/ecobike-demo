import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

@Injectable()
export class CashService {
  constructor(private readonly db:DatabaseService) {}
  async list(page:number,account:string|null,direction:string|null,from:string|null,to:string|null) {
    const result=await this.db.query<{total:number;inflow:string;outflow:string;net:string;entries:unknown[]}>(`
      WITH filtered AS (
        SELECT c.id,c.txn_type AS direction,c.amount,c.txn_date,c.cash_account,c.source_type,c.source_id,
          c.status,c.reversal_of_id,u.username AS created_by
        FROM cash_transactions c LEFT JOIN users u ON u.id=c.created_by
        WHERE ($1::text IS NULL OR c.cash_account=$1) AND ($2::text IS NULL OR c.txn_type=$2)
          AND ($3::date IS NULL OR c.txn_date>=($3::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'))
          AND ($4::date IS NULL OR c.txn_date<($4::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'))
      ), totals AS (
        SELECT count(*)::int AS total,
          COALESCE(sum(amount) FILTER (WHERE status='POSTED' AND direction='IN'),0) AS inflow,
          COALESCE(sum(amount) FILTER (WHERE status='POSTED' AND direction='OUT'),0) AS outflow FROM filtered
      ) SELECT total,inflow::text,outflow::text,(inflow-outflow)::text AS net,
        COALESCE((SELECT json_agg(p ORDER BY p."occurredAt" DESC,p.id::bigint DESC) FROM (
          SELECT id::text AS id,direction,amount::text AS amount,txn_date AS "occurredAt",cash_account AS account,
            source_type AS "sourceType",source_id::text AS "sourceId",status,
            reversal_of_id::text AS "reversalOfId",created_by AS "createdBy"
          FROM filtered ORDER BY txn_date DESC,filtered.id DESC LIMIT 20 OFFSET $5
        ) p),'[]'::json) AS entries FROM totals`,[account,direction,from,to,(page-1)*20]);
    return {...result.rows[0],page,pageSize:20};
  }
}
