import {Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';
import {DatabaseService} from '../../database/database.service';
import type {RevenueReportQuery} from './revenue-report.query';

// No current catalogue price, invoice join, customer fields or cost projection.
export const revenueReportSources=`WITH bounds AS (
 SELECT $1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS lo,
 $2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AS hi
), view_sources AS MATERIALIZED (
 SELECT order_id,channel,occurred_at,event_type,sum(net_revenue) AS amount,
 sum(cogs) AS cost,count(*) AS lines,count(*) FILTER(WHERE cogs IS NULL) AS missing_cost
 FROM v_revenue_events GROUP BY order_id,channel,occurred_at,event_type
), item_totals AS MATERIALIZED (
 SELECT i.order_id,count(*) AS n,sum(i.quantity::numeric*i.unit_price) AS gross
 FROM order_items i GROUP BY i.order_id
), sale_sources AS MATERIALIZED (
 SELECT o.id,o.code,o.channel,o.placed_at,o.status,o.tax_amount,o.shipping_fee,
 CASE WHEN o.channel='POS' THEN o.completed_at ELSE o.delivered_at END AS at,
 CASE WHEN v.lines=s.n AND v.amount=s.gross-o.discount_amount THEN v.amount ELSE s.gross-o.discount_amount END AS amount,
 (v.lines=s.n AND v.amount=s.gross-o.discount_amount) IS TRUE AS view_matches,
 (COALESCE(s.n,0)>0 AND s.gross=o.subtotal AND s.gross>=o.discount_amount) AS valid
 FROM orders o LEFT JOIN item_totals s ON s.order_id=o.id
 LEFT JOIN view_sources v ON v.order_id=o.id AND v.event_type='SALE'
 AND v.occurred_at=CASE WHEN o.channel='POS' THEN o.completed_at ELSE o.delivered_at END
 WHERE ($3='ALL' OR o.channel=$3)
), return_sources AS MATERIALIZED (
 SELECT r.id,s.id AS order_id,s.code,s.channel,r.completed_at AS at,
 r.net_return_amount AS amount,r.tax_return_amount AS tax,
 (r.qc_status='PASSED' AND r.approved_qty>0 AND r.approved_qty<=i.quantity
 AND i.order_id=r.order_id AND s.valid AND s.at IS NOT NULL AND s.at<=r.completed_at
 AND r.net_return_amount IS NOT NULL AND r.tax_return_amount IS NOT NULL
 AND (SELECT sum(x.approved_qty) FROM return_requests x WHERE x.order_item_id=r.order_item_id AND x.status='COMPLETED')<=i.quantity
 AND (SELECT sum(x.net_return_amount) FROM return_requests x WHERE x.order_id=r.order_id AND x.status='COMPLETED')<=s.amount
 AND (SELECT sum(x.tax_return_amount) FROM return_requests x WHERE x.order_id=r.order_id AND x.status='COMPLETED')<=s.tax_amount) AS valid
 FROM return_requests r JOIN sale_sources s ON s.id=r.order_id
 LEFT JOIN order_items i ON i.id=r.order_item_id WHERE r.status='COMPLETED'
), cash_sources AS MATERIALIZED (
 SELECT c.id,s.id AS order_id,s.code,s.channel,c.txn_date AS at,c.amount,c.txn_type,
 (c.reversal_of_id IS NULL AND NOT EXISTS(SELECT 1 FROM cash_transactions reversed
   WHERE reversed.reversal_of_id=c.id AND reversed.status='POSTED') AND
 ((c.source_type='PAYMENT' AND c.txn_type='IN' AND p.status='SUCCESS' AND c.amount=p.amount)
 OR (c.source_type='REFUND' AND c.txn_type='OUT' AND r.status='SUCCESS' AND c.amount=r.amount))
 AND (SELECT count(*) FROM cash_transactions x WHERE x.source_type=c.source_type AND x.source_id=c.source_id AND x.status='POSTED')=1) AS valid
 FROM cash_transactions c LEFT JOIN payments p ON c.source_type='PAYMENT' AND p.id=c.source_id
 LEFT JOIN refunds r ON c.source_type='REFUND' AND r.id=c.source_id
 JOIN sale_sources s ON s.id=COALESCE(p.order_id,r.order_id)
 WHERE c.status='POSTED' AND c.source_type IN ('PAYMENT','REFUND')
), events AS MATERIALIZED (
 SELECT 'SALE' AS type,s.id,s.id AS order_id,s.code,s.channel,s.at,s.amount,s.tax_amount AS tax,s.shipping_fee,
 s.valid FROM sale_sources s WHERE s.at IS NOT NULL
 UNION ALL SELECT 'RETURN',r.id,r.order_id,r.code,r.channel,r.at,-r.amount,-r.tax,0,r.valid FROM return_sources r
 UNION ALL SELECT CASE WHEN c.txn_type='IN' THEN 'CASH_IN' ELSE 'CASH_OUT' END,c.id,c.order_id,c.code,c.channel,c.at,c.amount,0,0,c.valid FROM cash_sources c
), in_period AS MATERIALIZED (
 SELECT e.* FROM events e,bounds b WHERE e.at>=b.lo AND e.at<b.hi
)`;

@Injectable()
export class RevenueReportService {
  constructor(private readonly db:DatabaseService) {}
  async read(q:RevenueReportQuery) {
    const client=await this.db.acquireClient();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const report=await this.readOnClient(q,client);
      await client.query('COMMIT');
      return report;
    } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
  }

  // Internal composition only: caller owns the single read-only transaction.
  async readOnClient(q:RevenueReportQuery,client:PoolClient,pageSize=20) {
    const params=[q.from,q.to,q.channel];
      const at=(await client.query('SELECT transaction_timestamp() AS at')).rows[0].at;
      const summary=(await client.query(revenueReportSources+`
       SELECT c.channel,
       COALESCE(sum(e.amount) FILTER(WHERE e.valid AND e.type='SALE'),0)::text AS sales,
       COALESCE(-sum(e.amount) FILTER(WHERE e.valid AND e.type='RETURN'),0)::text AS returns,
       COALESCE(sum(e.amount) FILTER(WHERE e.valid AND e.type IN ('SALE','RETURN')),0)::text AS net,
       COALESCE(sum(e.tax) FILTER(WHERE e.valid AND e.type IN ('SALE','RETURN')),0)::text AS vat,
       COALESCE(sum(e.shipping_fee) FILTER(WHERE e.valid AND e.type='SALE'),0)::text AS shipping,
       COALESCE(sum(e.amount) FILTER(WHERE e.valid AND e.type='CASH_IN'),0)::text AS collected,
       COALESCE(sum(e.amount) FILTER(WHERE e.valid AND e.type='CASH_OUT'),0)::text AS refunded,
       count(*) FILTER(WHERE e.valid AND e.type='SALE')::int AS delivered,
       count(e.id) FILTER(WHERE e.valid IS NOT TRUE)::int AS issues,
       (SELECT count(*)::int FROM sale_sources s,bounds b WHERE s.channel=c.channel AND s.placed_at>=b.lo AND s.placed_at<b.hi) AS placed
       FROM (VALUES ('ONLINE'),('POS')) c(channel) LEFT JOIN in_period e ON e.channel=c.channel
       WHERE ($3='ALL' OR c.channel=$3) GROUP BY c.channel ORDER BY c.channel`,params)).rows;
      const timing=(await client.query(revenueReportSources+` SELECT
       (SELECT count(*)::int FROM sale_sources WHERE at IS NULL AND status IN ('DELIVERED','COMPLETED','RETURNED')) AS sales,
       (SELECT count(*)::int FROM return_sources WHERE at IS NULL) AS returns`,params)).rows[0];
      const total=Number((await client.query(revenueReportSources+' SELECT count(*) FROM in_period',params)).rows[0].count);
      const posting=(await client.query(revenueReportSources+` SELECT
       (SELECT count(*)::int FROM payments p JOIN sale_sources s ON s.id=p.order_id,bounds b
        WHERE p.status='SUCCESS' AND (p.paid_at IS NULL OR (p.paid_at>=b.lo AND p.paid_at<b.hi))
        AND NOT EXISTS(SELECT 1 FROM cash_transactions c WHERE c.source_type='PAYMENT' AND c.source_id=p.id AND c.status='POSTED')) AS payments,
       (SELECT count(*)::int FROM refunds r JOIN sale_sources s ON s.id=r.order_id,bounds b
        WHERE r.status='SUCCESS' AND (r.completed_at IS NULL OR (r.completed_at>=b.lo AND r.completed_at<b.hi))
        AND NOT EXISTS(SELECT 1 FROM cash_transactions c WHERE c.source_type='REFUND' AND c.source_id=r.id AND c.status='POSTED')) AS refunds,
       (SELECT count(*)::int FROM cash_transactions c,bounds b WHERE c.status='POSTED' AND c.txn_date>=b.lo AND c.txn_date<b.hi
        AND ((c.source_type='PAYMENT' AND NOT EXISTS(SELECT 1 FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.id=c.source_id))
         OR (c.source_type='REFUND' AND NOT EXISTS(SELECT 1 FROM refunds r JOIN orders o ON o.id=r.order_id WHERE r.id=c.source_id)))) AS orphans`,params)).rows[0];
      const entries=(await client.query(revenueReportSources+` SELECT e.type,e.id::text AS id,e.order_id::text AS "orderId",e.code,e.channel,e.at,
       CASE WHEN e.valid THEN e.amount::text ELSE NULL END AS amount,
       CASE WHEN e.valid THEN e.tax::text ELSE NULL END AS vat,
       e.valid IS TRUE AS valid FROM in_period e ORDER BY e.at DESC,e.type,e.id DESC LIMIT $5 OFFSET $4`,[...params,(q.page-1)*pageSize,pageSize])).rows;
      const viewDiagnostics=(await client.query(revenueReportSources+` SELECT count(*)::int AS "mismatchedSales"
       FROM sale_sources s,bounds b WHERE s.at>=b.lo AND s.at<b.hi AND NOT s.view_matches`,params)).rows[0];
      return {at,timezone:'Asia/Ho_Chi_Minh',...q,pageSize,total,summary,entries,timing,posting,viewDiagnostics,
        complete:viewDiagnostics.mismatchedSales===0&&summary.every(r=>r.issues===0)&&timing.sales===0&&timing.returns===0&&posting.payments===0&&posting.refunds===0&&posting.orphans===0};
  }
}
