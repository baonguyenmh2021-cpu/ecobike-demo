import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';

@Injectable()
export class StockNotificationsService {
  constructor(private readonly database: DatabaseService) {}

  // Call within the stock writer's transaction. The stock row serializes episode transitions.
  async sync(client: PoolClient, productId: string): Promise<void> {
    const stock = (await client.query<{
      quantity_on_hand: number; reserved_quantity: number; quarantine_quantity: number; min_quantity: number;
    }>('SELECT quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity FROM inventories WHERE product_id=$1 FOR UPDATE', [productId])).rows[0];
    const product = (await client.query<{sku: string; name: string}>('SELECT sku,name FROM products WHERE id=$1', [productId])).rows[0];
    if (!product) return;
    const available = stock ? BigInt(stock.quantity_on_hand) - BigInt(stock.reserved_quantity) - BigInt(stock.quarantine_quantity) : null;
    const consistent = stock && available !== null && available >= 0n && stock.quantity_on_hand >= 0 &&
      stock.reserved_quantity >= 0 && stock.quarantine_quantity >= 0 && stock.min_quantity >= 0;
    const low = consistent && available! < BigInt(stock.min_quantity);
    const open = await client.query<{id: string}>(`SELECT id FROM notifications
      WHERE channel='INVENTORY' AND recipient=$1 AND status='OPEN' ORDER BY id FOR UPDATE`, [productId]);
    if (!low) {
      if (open.rows.length) await client.query(`UPDATE notifications SET status=$2,
        body=(body::jsonb || jsonb_build_object('closedAt',clock_timestamp(),'closingAvailable',$3::text))::text
        WHERE id=ANY($1::bigint[])`, [open.rows.map(row => row.id), consistent ? 'RESOLVED' : 'INVALIDATED', available?.toString() ?? null]);
      return;
    }
    if (open.rows.length) return;
    await client.query(`INSERT INTO notifications(channel,recipient,title,status,event_key,body)
      VALUES ('INVENTORY',$1,$2,'OPEN',$3,$4)`, [productId, `Tồn thấp: ${product.sku}`,
      `inventory-low:${productId}:${randomUUID()}`, JSON.stringify({ productId, sku: product.sku,
        name: product.name, available: available!.toString(), minimum: stock.min_quantity,
        shortfall: (BigInt(stock.min_quantity) - available!).toString() })]);
  }

  async list(page: number, status: string) {
    const result = await this.database.query<{total: number; entries: Array<{id: string; title: string; status: string; createdAt: string; body: string}>}>(`
      WITH filtered AS (SELECT id,title,status,created_at,body FROM notifications
        WHERE channel='INVENTORY' AND ($1::text='' OR status=$1))
      SELECT count(*)::int AS total, COALESCE((SELECT json_agg(row ORDER BY row.id::bigint DESC) FROM (
        SELECT id::text AS id,title,status,created_at AS "createdAt",body
        FROM filtered ORDER BY filtered.id DESC LIMIT 20 OFFSET $2
      ) row),'[]'::json) AS entries FROM filtered`, [status, (page - 1) * 20]);
    const { total, entries } = result.rows[0];
    return { total, page, pageSize: 20, entries: entries.map(({body, ...row}) => {
      const snapshot = JSON.parse(body) as {sku: string; name: string; available: string; minimum: number; shortfall: string; closedAt?: string};
      return {...row, sku: snapshot.sku, name: snapshot.name, available: snapshot.available,
        minimum: snapshot.minimum, shortfall: snapshot.shortfall, closedAt: snapshot.closedAt ?? null};
    }) };
  }
}
