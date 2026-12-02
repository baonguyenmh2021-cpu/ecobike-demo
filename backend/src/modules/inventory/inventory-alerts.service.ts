import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

@Injectable()
export class InventoryAlertsService {
  constructor(private readonly db: DatabaseService) {}

  async list(page: number, state: string, search: string) {
    // A single SQL statement keeps totals and rows on the same snapshot. Never writes on GET.
    const result = await this.db.query<{total: number; low: number; inconsistent: number; entries: unknown[]}>(`
      WITH stock AS (
        SELECT p.id, p.sku, p.name, i.quantity_on_hand, i.reserved_quantity,
          i.quarantine_quantity, i.min_quantity,
          i.quantity_on_hand::bigint-i.reserved_quantity-i.quarantine_quantity AS available,
          CASE WHEN i.product_id IS NULL OR i.quantity_on_hand<0 OR i.reserved_quantity<0
            OR i.quarantine_quantity<0 OR i.min_quantity<0
            OR i.quantity_on_hand::bigint-i.reserved_quantity-i.quarantine_quantity<0
            THEN 'INCONSISTENT'
            WHEN i.quantity_on_hand::bigint-i.reserved_quantity-i.quarantine_quantity<i.min_quantity
            THEN 'LOW' ELSE 'OK' END AS state
        FROM products p LEFT JOIN inventories i ON i.product_id=p.id
        WHERE strpos(lower(p.sku),lower($1))>0 OR strpos(lower(p.name),lower($1))>0
      ), filtered AS (
        SELECT * FROM stock WHERE state<>'OK' AND ($2::text='' OR state=$2)
      ) SELECT count(*)::int AS total,
        count(*) FILTER (WHERE state='LOW')::int AS low,
        count(*) FILTER (WHERE state='INCONSISTENT')::int AS inconsistent,
        COALESCE((SELECT json_agg(row ORDER BY row.id::bigint DESC) FROM (
          SELECT id::text AS id,sku,name,quantity_on_hand AS "onHand",reserved_quantity AS reserved,
            quarantine_quantity AS quarantine,min_quantity AS minimum,available::text AS available,state,
            CASE WHEN state='LOW' THEN (min_quantity-available)::text ELSE NULL END AS shortfall
          FROM filtered ORDER BY filtered.id DESC LIMIT 20 OFFSET $3
        ) row),'[]'::json) AS entries FROM filtered`, [search, state, (page - 1) * 20]);
    return { ...result.rows[0], page, pageSize: 20 };
  }
}
