import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import type { InventoryReportQuery } from './inventory-report.query';

// Read projection owned by inventory. No valuation or customer-facing stock disclosure.
const projection = `SELECT p.id::text AS id,p.sku,p.name,p.product_kind AS kind,p.status,
 i.quantity_on_hand AS "onHand",i.reserved_quantity AS reserved,
 i.quarantine_quantity AS quarantine,i.min_quantity AS minimum,i.version,
 (i.quantity_on_hand::bigint-i.reserved_quantity-i.quarantine_quantity)::text AS available,
 CASE WHEN i.product_id IS NULL OR i.quantity_on_hand::bigint<i.reserved_quantity::bigint+i.quarantine_quantity
   THEN 'INCONSISTENT' WHEN i.quantity_on_hand::bigint-i.reserved_quantity-i.quarantine_quantity<i.min_quantity
   THEN 'LOW' ELSE 'OK' END AS state,
 COALESCE(m.incoming,0)::text AS incoming,COALESCE(m.outgoing,0)::text AS outgoing,
 COALESCE(m.net,0)::text AS net,COALESCE(m.balance,0)::text AS "ledgerBalance",
 CASE WHEN i.product_id IS NULL THEN NULL ELSE COALESCE(m.balance,0)=i.quantity_on_hand END AS "ledgerMatches"
 FROM selected_products p LEFT JOIN inventories i ON i.product_id=p.id
 LEFT JOIN LATERAL (SELECT
 sum(s.signed_qty::bigint) FILTER (WHERE s.occurred_at >= $1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
   AND s.occurred_at < $2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AND s.signed_qty>0) AS incoming,
 -sum(s.signed_qty::bigint) FILTER (WHERE s.occurred_at >= $1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
   AND s.occurred_at < $2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh' AND s.signed_qty<0) AS outgoing,
 sum(s.signed_qty::bigint) FILTER (WHERE s.occurred_at >= $1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
   AND s.occurred_at < $2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AS net,
 sum(s.signed_qty::bigint) AS balance FROM stock_movements s WHERE s.product_id=p.id) m ON true`;

@Injectable()
export class InventoryReportService {
  constructor(private readonly db: DatabaseService) {}

  async read(q: InventoryReportQuery, productId?: string) {
    const client = await this.db.acquireClient();
    try {
      // One consistent snapshot for count, stock, period movement and serial pages; GET cannot write.
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const at = (await client.query('SELECT transaction_timestamp() AS at')).rows[0].at;
      const where = ' WHERE ($3::text=\'\' OR p.sku=$3) AND ($4::bigint IS NULL OR p.id=$4)';
      const params = [q.from, q.to, q.sku, productId ?? null];
      const total = Number((await client.query(`SELECT count(*) FROM products p
        WHERE ($1::text='' OR p.sku=$1) AND ($2::bigint IS NULL OR p.id=$2)`, [q.sku, productId ?? null])).rows[0].count);
      // Page the product IDs before ledger aggregation; deep pages never aggregate skipped SKUs.
      const entries = (await client.query(`WITH selected_products AS MATERIALIZED (
        SELECT p.id,p.sku,p.name,p.product_kind,p.status FROM products p` + where +
        ' ORDER BY p.id DESC LIMIT 20 OFFSET $5) ' + projection + ' ORDER BY p.id DESC',
        [...params, (q.page - 1) * 20])).rows;
      if (productId && !total) throw new NotFoundException('Không tìm thấy SKU.');
      let detail: Record<string, unknown> = {};
      if (productId) {
        const movementTotal = Number((await client.query(`SELECT count(*) FROM stock_movements s WHERE s.product_id=$1
          AND s.occurred_at >= $2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
          AND s.occurred_at < $3::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'`, [productId, q.from, q.to])).rows[0].count);
        const movements = (await client.query(`SELECT s.id::text AS id,s.movement_type AS type,
          s.signed_qty AS quantity,s.source_type AS source,s.source_id::text AS "sourceId",
          s.vehicle_unit_id::text AS "vehicleUnitId",s.occurred_at AS at
          FROM stock_movements s WHERE s.product_id=$1
          AND s.occurred_at >= $2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
          AND s.occurred_at < $3::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'
          ORDER BY s.occurred_at DESC,s.id DESC LIMIT 20 OFFSET $4`,
          [productId, q.from, q.to, (q.movementPage - 1) * 20])).rows;
        const unitTotal = Number((await client.query('SELECT count(*) FROM vehicle_units v WHERE v.product_id=$1', [productId])).rows[0].count);
        const units = (await client.query(`SELECT v.id::text AS id,v.frame_number AS frame,v.status,
          v.status IN ('AVAILABLE','RESERVED','QC_PENDING','RETURN_QC','UNSELLABLE') AS physical
          FROM vehicle_units v WHERE v.product_id=$1 ORDER BY v.id DESC LIMIT 20 OFFSET $2`,
          [productId, (q.unitPage - 1) * 20])).rows;
        const unitStates = (await client.query(`SELECT v.status,count(*)::int AS quantity FROM vehicle_units v
          WHERE v.product_id=$1 GROUP BY v.status ORDER BY v.status`, [productId])).rows;
        const physicalStates = ['AVAILABLE','RESERVED','QC_PENDING','RETURN_QC','UNSELLABLE'];
        const physicalUnits = unitStates.filter(row => physicalStates.includes(row.status))
          .reduce((sum, row) => sum + row.quantity, 0);
        detail = {movementTotal, movements, unitTotal, units, unitStates, physicalUnits,
          serialMatches: entries[0]?.kind === 'VEHICLE' ? physicalUnits === entries[0].onHand : null,
          movementPage: q.movementPage, unitPage: q.unitPage};
      }
      await client.query('COMMIT');
      return {at, timezone: 'Asia/Ho_Chi_Minh', from: q.from, to: q.to, sku: q.sku,
        page: q.page, pageSize: 20, total, entries, ...detail};
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
}
