import {Injectable} from '@nestjs/common';
import {DatabaseService} from '../../database/database.service';
import {RevenueReportService,revenueReportSources} from './revenue-report.service';
import type {FinanceReportQuery} from './finance-report.query';

const costSources=revenueReportSources+`, cost_events AS MATERIALIZED (
 SELECT e.type,e.id,e.order_id,e.code,e.channel,e.at,CASE WHEN v.missing_cost=0 AND v.lines=c.lines AND v.cost=c.amount THEN v.cost ELSE c.amount END AS amount,
 (e.valid AND c.missing=0 AND c.lines>0) IS TRUE AS valid
 FROM in_period e LEFT JOIN LATERAL (
  SELECT count(*) AS lines,count(*) FILTER(WHERE i.cogs_amount IS NULL OR i.cogs_amount<0) AS missing,
  sum(i.cogs_amount) AS amount FROM order_items i WHERE i.order_id=e.order_id
 ) c ON true LEFT JOIN view_sources v ON v.order_id=e.order_id AND v.event_type='SALE' AND v.occurred_at=e.at
 WHERE e.type='SALE'
 UNION ALL
 SELECT e.type,e.id,e.order_id,e.code,e.channel,e.at,CASE WHEN v.lines=1 AND v.missing_cost=0 AND v.cost=-r.cogs_reversal_amount THEN v.cost ELSE -r.cogs_reversal_amount END,
 (e.valid AND r.cogs_reversal_amount IS NOT NULL AND i.cogs_amount IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM return_requests missing WHERE missing.order_item_id=i.id AND missing.status='COMPLETED' AND missing.cogs_reversal_amount IS NULL)
 AND (SELECT sum(x.cogs_reversal_amount) FROM return_requests x WHERE x.order_item_id=i.id AND x.status='COMPLETED')<=i.cogs_amount) IS TRUE
 FROM in_period e JOIN return_requests r ON r.id=e.id JOIN order_items i ON i.id=r.order_item_id
 LEFT JOIN view_sources v ON v.order_id=e.order_id AND v.event_type='RETURN' AND v.occurred_at=e.at
 WHERE e.type='RETURN'
)`;
const cashSources=`WITH cash AS (
 SELECT c.*,COALESCE(po.channel,ro.channel,deo.channel) AS channel
 FROM cash_transactions c
 LEFT JOIN payments p ON c.source_type='PAYMENT' AND p.id=c.source_id
 LEFT JOIN orders po ON po.id=p.order_id
 LEFT JOIN refunds r ON c.source_type='REFUND' AND r.id=c.source_id
 LEFT JOIN orders ro ON ro.id=r.order_id
 LEFT JOIN debt_payments dp ON c.source_type='DEBT_PAYMENT' AND dp.id=c.source_id AND dp.cash_transaction_id=c.id
 LEFT JOIN debts d ON d.id=dp.debt_id AND d.party_type='CUSTOMER' AND d.source_type='ORDER'
 LEFT JOIN orders deo ON deo.id=d.source_id
 WHERE c.status='POSTED' AND c.txn_date >= $1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
 AND c.txn_date < $2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
), selected AS (SELECT * FROM cash WHERE $3::text='ALL' OR channel=$3)`;

@Injectable()
export class FinanceReportService {
 constructor(private readonly db:DatabaseService,private readonly revenue:RevenueReportService) {}
 async read(q:FinanceReportQuery,exportAll=false){
  const pageSize=exportAll?5001:20;
  const client=await this.db.acquireClient(),params=[q.from,q.to,q.channel];
  try{
   await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   const revenue=await this.revenue.readOnClient({from:q.from,to:q.to,channel:q.channel,page:q.page},client,pageSize);
   const costs=(await client.query(costSources+` SELECT c.channel,
    COALESCE(sum(e.amount) FILTER(WHERE e.valid AND e.type='SALE'),0)::text AS sold,
    COALESCE(-sum(e.amount) FILTER(WHERE e.valid AND e.type='RETURN'),0)::text AS reversed,
    COALESCE(sum(e.amount) FILTER(WHERE e.valid),0)::text AS net,
    count(e.id) FILTER(WHERE NOT e.valid)::int AS issues
    FROM (VALUES('ONLINE'),('POS')) c(channel) LEFT JOIN cost_events e ON e.channel=c.channel
    WHERE $3::text='ALL' OR c.channel=$3 GROUP BY c.channel ORDER BY c.channel`,params)).rows;
   const costTotal=Number((await client.query(costSources+' SELECT count(*) FROM cost_events',params)).rows[0].count);
   const costEntries=(await client.query(costSources+` SELECT e.type,e.id::text AS id,e.order_id::text AS "orderId",e.code,e.channel,e.at,e.valid,
    CASE WHEN e.valid THEN e.amount::text ELSE NULL END AS amount FROM cost_events e
    ORDER BY e.at DESC,e.type,e.id DESC LIMIT $5 OFFSET $4`,[...params,(q.costPage-1)*pageSize,pageSize])).rows;
   const cash=(await client.query(cashSources+` SELECT
    COALESCE(sum(amount) FILTER(WHERE txn_type='IN'),0)::text AS inflow,
    COALESCE(sum(amount) FILTER(WHERE txn_type='OUT'),0)::text AS outflow,
    (COALESCE(sum(amount) FILTER(WHERE txn_type='IN'),0)-COALESCE(sum(amount) FILTER(WHERE txn_type='OUT'),0))::text AS net,
    count(*) FILTER(WHERE txn_type NOT IN ('IN','OUT'))::int AS issues,
    (SELECT count(*)::int FROM cash WHERE channel IS NULL) AS unallocated,
    (SELECT count(*)::int FROM selected) AS total FROM selected`,params)).rows[0];
   const cashEntries=(await client.query(cashSources+` SELECT s.id::text AS id,s.txn_type AS direction,s.amount::text AS amount,s.txn_date AS at,
    s.cash_account AS account,s.source_type AS source,s.source_id::text AS "sourceId",s.reversal_of_id::text AS "reversalOfId"
    FROM selected s ORDER BY s.txn_date DESC,s.id DESC LIMIT $5 OFFSET $4`,[...params,(q.cashPage-1)*pageSize,pageSize])).rows;
   const debtRows=(await client.query(`SELECT d.party_type AS party,
    count(*)::int AS count,COALESCE(sum(d.total_amount),0)::text AS total,
    COALESCE(sum(d.paid_amount),0)::text AS paid,
    COALESCE(sum(d.total_amount-d.paid_amount),0)::text AS outstanding,
    count(*) FILTER(WHERE d.paid_amount>d.total_amount OR d.party_type NOT IN ('CUSTOMER','SUPPLIER'))::int AS issues
    FROM debts d GROUP BY d.party_type ORDER BY d.party_type`)).rows;
   const viewDiagnostics=revenue.viewDiagnostics;
   await client.query('COMMIT');
   return {at:revenue.at,...q,timezone:'Asia/Ho_Chi_Minh',revenue,costs,costTotal,costEntries,
    cash:{...cash,entries:cashEntries,basis:'POSTED_LEDGER',unallocatedScope:'STORE_PERIOD',
     complete:cash.issues===0&&(q.channel==='ALL'||cash.unallocated===0)},
    viewDiagnostics,expenses:{status:'STORAGE_REVIEW_REQUIRED',amount:null},
    debts:{basis:'CURRENT_BALANCE',asOf:revenue.at,scope:'STORE',periodFiltered:false,channelFiltered:false,rows:debtRows},
    operatingProfit:{status:'INCOMPLETE_EXPENSES',amount:null},complete:false};
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
 }
}
