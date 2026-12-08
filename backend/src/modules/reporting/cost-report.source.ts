import type { PoolClient } from 'pg';
import { revenueReportSources } from './revenue-report.service';

export const costSources =
  revenueReportSources +
  `, cost_events AS MATERIALIZED (
 SELECT e.type,e.id,e.order_id,e.code,e.channel,e.at,
   CASE WHEN v.missing_cost=0 AND v.lines=c.lines AND v.cost=c.amount THEN v.cost ELSE c.amount END AS amount,
   (e.valid AND c.missing=0 AND c.lines>0) IS TRUE AS valid
 FROM in_period e
 LEFT JOIN LATERAL (
   SELECT count(*) AS lines,
          count(*) FILTER(WHERE i.cogs_amount IS NULL OR i.cogs_amount<0) AS missing,
          sum(i.cogs_amount) AS amount
   FROM order_items i
   WHERE i.order_id=e.order_id
 ) c ON true
 LEFT JOIN view_sources v ON v.order_id=e.order_id AND v.event_type='SALE' AND v.occurred_at=e.at
 WHERE e.type='SALE'
 UNION ALL
 SELECT e.type,e.id,e.order_id,e.code,e.channel,e.at,
   CASE WHEN v.lines=1 AND v.missing_cost=0 AND v.cost=-r.cogs_reversal_amount THEN v.cost ELSE -r.cogs_reversal_amount END,
   (e.valid AND r.cogs_reversal_amount IS NOT NULL AND i.cogs_amount IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM return_requests missing WHERE missing.order_item_id=i.id AND missing.status='COMPLETED' AND missing.cogs_reversal_amount IS NULL)
    AND (SELECT sum(x.cogs_reversal_amount) FROM return_requests x WHERE x.order_item_id=i.id AND x.status='COMPLETED')<=i.cogs_amount) IS TRUE
 FROM in_period e
 JOIN return_requests r ON r.id=e.id
 JOIN order_items i ON i.id=r.order_item_id
 LEFT JOIN view_sources v ON v.order_id=e.order_id AND v.event_type='RETURN' AND v.occurred_at=e.at
 WHERE e.type='RETURN'
)`;

export type ChannelCostSummary = {
  channel: string;
  sold: string;
  reversed: string;
  net: string;
  issues: number;
};

export type CostEventEntry = {
  type: string;
  id: string;
  orderId: string;
  code: string;
  channel: string;
  at: Date;
  valid: boolean;
  amount: string | null;
};

export async function readCostReportOnClient(
  client: PoolClient,
  q: { from: string; to: string; channel: string },
  costPage: number,
  pageSize: number,
) {
  const params = [q.from, q.to, q.channel];
  const costs = (
    await client.query<ChannelCostSummary>(
      costSources +
        ` SELECT c.channel,
                 COALESCE(sum(e.amount) FILTER(WHERE e.valid AND e.type='SALE'),0)::text AS sold,
                 COALESCE(-sum(e.amount) FILTER(WHERE e.valid AND e.type='RETURN'),0)::text AS reversed,
                 COALESCE(sum(e.amount) FILTER(WHERE e.valid),0)::text AS net,
                 count(e.id) FILTER(WHERE NOT e.valid)::int AS issues
          FROM (VALUES('ONLINE'),('POS')) c(channel)
          LEFT JOIN cost_events e ON e.channel=c.channel
          WHERE $3::text='ALL' OR c.channel=$3
          GROUP BY c.channel
          ORDER BY c.channel`,
      params,
    )
  ).rows;

  const costTotal = Number(
    (
      await client.query<{ count: string }>(
        costSources + ' SELECT count(*) FROM cost_events',
        params,
      )
    ).rows[0].count,
  );

  const costEntries = (
    await client.query<CostEventEntry>(
      costSources +
        ` SELECT e.type,
                 e.id::text AS id,
                 e.order_id::text AS "orderId",
                 e.code,
                 e.channel,
                 e.at,
                 e.valid,
                 CASE WHEN e.valid THEN e.amount::text ELSE NULL END AS amount
          FROM cost_events e
          ORDER BY e.at DESC, e.type, e.id DESC
          LIMIT $5 OFFSET $4`,
      [...params, (costPage - 1) * pageSize, pageSize],
    )
  ).rows;

  return { costs, costTotal, costEntries };
}
