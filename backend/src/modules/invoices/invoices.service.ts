import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { BadRequestException, ConflictException, Injectable,
  NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { IssueInvoiceDto } from './dto/issue-invoice.dto';

interface InvoiceRow {
  id: string; code: string; order_id: string; invoice_type: string;
  parent_invoice_id: string | null; vat_amount: string | null;
  total_amount: string; discount_amount: string | null;
  issued_at: Date | null; status: string; snapshot: Record<string, unknown> | null;
}

@Injectable()
export class InvoicesService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService) {}

  async list(page:number,search:string,type:string|null) {
    const result=await this.database.query<{total:number;invoices:unknown[]}>(`
      WITH filtered AS (
        SELECT i.id,i.code,i.order_id,COALESCE(i.snapshot->'order'->>'code',i.snapshot->>'orderCode',o.code) AS order_code,
          i.invoice_type,i.parent_invoice_id,i.total_amount,i.vat_amount,i.discount_amount,i.issued_at,i.status
        FROM invoices i JOIN orders o ON o.id=i.order_id WHERE i.status='ISSUED'
          AND ($1::text IS NULL OR i.invoice_type=$1)
          AND ($2::text='' OR strpos(lower(i.code),lower($2))>0 OR
            strpos(lower(COALESCE(i.snapshot->'order'->>'code',i.snapshot->>'orderCode',o.code)),lower($2))>0)
      ) SELECT (SELECT count(*)::int FROM filtered) AS total,
        COALESCE((SELECT json_agg(p ORDER BY p."issuedAt" DESC NULLS LAST,p.id::bigint DESC) FROM (
          SELECT id::text AS id,code,order_id::text AS "orderId",order_code AS "orderCode",
            invoice_type AS "invoiceType",parent_invoice_id::text AS "parentInvoiceId",total_amount::text AS "totalAmount",
            vat_amount::text AS "vatAmount",discount_amount::text AS "discountAmount",issued_at AS "issuedAt",status
          FROM filtered ORDER BY issued_at DESC NULLS LAST,filtered.id DESC LIMIT 20 OFFSET $3
        ) p),'[]'::json) AS invoices`,[type,search,(page-1)*20]);
    return {...result.rows[0],page,pageSize:20};
  }

  async detail(id: string) {
    const result = await this.database.query<InvoiceRow>(`SELECT id,code,order_id,
      invoice_type,parent_invoice_id,vat_amount,total_amount,discount_amount,
      issued_at,status,snapshot FROM invoices WHERE id=$1 AND status='ISSUED'`, [id]);
    const row = result.rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy chứng từ nội bộ.');
    return this.view(row);
  }

  private view(row: InvoiceRow) {
    const { operationKey: _operationKey, fingerprint: _fingerprint,
      ...snapshot } = row.snapshot ?? {};
    return { id: row.id, code: row.code, orderId: row.order_id,
      invoiceType: row.invoice_type, parentInvoiceId: row.parent_invoice_id,
      vatAmount: row.vat_amount, totalAmount: row.total_amount,
      discountAmount: row.discount_amount, issuedAt: row.issued_at,
      status: row.status, snapshot };
  }

  async issue(input: IssueInvoiceDto, idempotencyKey: string, actorId: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    }
    if (BigInt(input.orderId) > 9223372036854775807n ||
      (input.returnRequestId && BigInt(input.returnRequestId) > 9223372036854775807n)) {
      throw new BadRequestException('ID nghiệp vụ không hợp lệ.');
    }
    if ((input.invoiceType === 'ORIGINAL' && input.returnRequestId) ||
      (input.invoiceType === 'ADJUSTMENT' && !input.returnRequestId)) {
      throw new BadRequestException('Loại chứng từ và yêu cầu đổi trả không khớp.');
    }
    const operationKey = `UC22:${idempotencyKey.toLowerCase()}`;
    const fingerprint = createHash('sha256').update(JSON.stringify({
      orderId: input.orderId, invoiceType: input.invoiceType,
      returnRequestId: input.returnRequestId ?? null })).digest('hex');
    return this.transactions.run(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`invoice:${operationKey}`]);
      const prior = await client.query<InvoiceRow>(`SELECT id,code,order_id,
        invoice_type,parent_invoice_id,vat_amount,total_amount,discount_amount,
        issued_at,status,snapshot FROM invoices
        WHERE snapshot->>'operationKey'=$1 ORDER BY id DESC LIMIT 1`, [operationKey]);
      if (prior.rows[0]) {
        if (prior.rows[0].snapshot?.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa chứng từ đã dùng với dữ liệu khác.');
        }
        return { invoice: this.view(prior.rows[0]), changed: false };
      }
      const order = await client.query<{ id: string; code: string; status: string;
        payment_status: string; receiver_name: string; receiver_phone: string | null;
        customer_id: string | null; channel: string; subtotal: string;
        discount_amount: string; shipping_fee: string; tax_amount: string;
        total_amount: string }>(`SELECT id,code,status,payment_status,
        receiver_name,receiver_phone,customer_id,channel,subtotal,discount_amount,
        shipping_fee,tax_amount,total_amount FROM orders WHERE id=$1 FOR UPDATE`,
      [input.orderId]);
      const row = order.rows[0];
      if (!row) throw new NotFoundException('Không tìm thấy đơn hàng.');
      const actor = await client.query(`SELECT 1 FROM employees WHERE user_id=$1
        AND status='ACTIVE'`, [actorId]);
      if (!actor.rowCount) throw new ConflictException('Nhân viên phát hành chưa hợp lệ.');
      let parentId: string | null = null;
      let vatAmount = row.tax_amount;
      let totalAmount = row.total_amount;
      let discountAmount = row.discount_amount;
      let snapshot: Record<string, unknown>;
      if (input.invoiceType === 'ORIGINAL') {
        if (!['HANDED_OVER','DELIVERED','COMPLETED'].includes(row.status) ||
          row.payment_status !== 'PAID') {
          throw new ConflictException('Đơn chưa bàn giao/hoàn tất và thanh toán đủ.');
        }
        const captured = await client.query<{ covered: boolean }>(`SELECT
          COALESCE(sum(p.amount) FILTER (WHERE p.status='SUCCESS'),0)>=o.total_amount
          AS covered FROM orders o LEFT JOIN payments p ON p.order_id=o.id
          WHERE o.id=$1 GROUP BY o.id`, [row.id]);
        if (!captured.rows[0]?.covered) {
          throw new ConflictException('Khoản thu chưa khớp tổng đơn.');
        }
        const existing = await client.query(`SELECT 1 FROM invoices WHERE order_id=$1
          AND invoice_type='ORIGINAL' AND status='ISSUED'`, [row.id]);
        if (existing.rowCount) throw new ConflictException('Đơn đã có chứng từ gốc.');
        const items = await client.query<{ id: string; sku_snapshot: string | null;
          name_snapshot: string | null; quantity: number; unit_price: string;
          discount_amount: string | null; tax_amount: string | null }>(`
          SELECT id,sku_snapshot,name_snapshot,quantity,unit_price,
          discount_amount,tax_amount FROM order_items WHERE order_id=$1 ORDER BY id`,
        [row.id]);
        if (!items.rows.length) throw new ConflictException('Đơn không có dòng hàng.');
        snapshot = { kind: 'INTERNAL', order: row, items: items.rows,
          operationKey, fingerprint };
      } else {
        const original = await client.query<InvoiceRow>(`SELECT id,code,order_id,
          invoice_type,parent_invoice_id,vat_amount,total_amount,discount_amount,
          issued_at,status,snapshot FROM invoices WHERE order_id=$1
          AND invoice_type='ORIGINAL' AND status='ISSUED' FOR UPDATE`, [row.id]);
        if (!original.rows[0]) throw new ConflictException('Thiếu chứng từ gốc đã phát hành.');
        const returned = await client.query<{ id: string; order_id: string;
          status: string; qc_status: string | null; approved_qty: number | null;
          net_return_amount: string | null; tax_return_amount: string | null }>(`
          SELECT id,order_id,status,qc_status,approved_qty,net_return_amount,
          tax_return_amount FROM return_requests WHERE id=$1 FOR UPDATE`,
        [input.returnRequestId]);
        const request = returned.rows[0];
        if (!request || request.order_id !== row.id || request.status !== 'COMPLETED' ||
          request.qc_status !== 'PASSED' || !request.approved_qty) {
          throw new ConflictException('Đổi trả chưa hoàn tất và được duyệt.');
        }
        const duplicate = await client.query(`SELECT 1 FROM invoices WHERE
          invoice_type='ADJUSTMENT' AND status='ISSUED'
          AND snapshot->>'returnRequestId'=$1`, [request.id]);
        if (duplicate.rowCount) throw new ConflictException('Đổi trả đã có chứng từ điều chỉnh.');
        const amount = await client.query<{ total: string; valid: boolean }>(`
          SELECT ($1::numeric+$2::numeric)::text AS total,
            $1::numeric+$2::numeric>0 AS valid`,
        [request.net_return_amount ?? '0', request.tax_return_amount ?? '0']);
        if (!amount.rows[0].valid) throw new ConflictException('Giá trị điều chỉnh không hợp lệ.');
        const remaining = await client.query<{ fits: boolean }>(`SELECT
          $1::numeric<=i.total_amount+COALESCE(sum(a.total_amount),0)
          AS fits FROM invoices i LEFT JOIN invoices a
          ON a.parent_invoice_id=i.id AND a.invoice_type='ADJUSTMENT'
          AND a.status='ISSUED' WHERE i.id=$2 GROUP BY i.id`,
        [amount.rows[0].total, original.rows[0].id]);
        if (!remaining.rows[0].fits) {
          throw new ConflictException('Tổng điều chỉnh vượt chứng từ gốc.');
        }
        parentId = original.rows[0].id;
        totalAmount = `-${amount.rows[0].total}`;
        vatAmount = `-${request.tax_return_amount ?? '0'}`;
        discountAmount = '0';
        snapshot = { kind: 'INTERNAL', orderCode: row.code,
          originalInvoiceId: parentId, returnRequestId: request.id,
          return: request, operationKey, fingerprint };
      }
      // Imported/seeded codes need not match their row IDs. Reserve another
      // sequence value when its printable code is already in use.
      let invoiceId: string;
      let code: string;
      do {
        invoiceId = (await client.query<{ id: string }>(`
          SELECT nextval(pg_get_serial_sequence('invoices','id'))::text AS id`)).rows[0].id;
        code = `INV${invoiceId}`;
      } while ((await client.query('SELECT 1 FROM invoices WHERE code=$1',[code])).rowCount);
      const issued = await client.query<InvoiceRow>(`INSERT INTO invoices(id,code,
        order_id,invoice_type,parent_invoice_id,vat_amount,total_amount,
        discount_amount,issued_at,status,snapshot)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now(),'ISSUED',$9::jsonb)
        RETURNING id,code,order_id,invoice_type,parent_invoice_id,vat_amount,
          total_amount,discount_amount,issued_at,status,snapshot`,
      [invoiceId, code, row.id, input.invoiceType, parentId, vatAmount,
        totalAmount, discountAmount, JSON.stringify(snapshot)]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'INVOICE_ISSUED','invoices',$2,$3::jsonb)`,
      [actorId, invoiceId, JSON.stringify({ code, orderId: row.id,
        invoiceType: input.invoiceType, parentId })]);
      return { invoice: this.view(issued.rows[0]), changed: true };
    });
  }

  async issueOriginalOnClient(
    client: PoolClient,
    orderId: string,
    operationKey: string,
    fingerprint: string,
    actorId: string,
  ) {
    const order = await client.query<{
      id: string;
      code: string;
      status: string;
      payment_status: string;
      receiver_name: string;
      receiver_phone: string | null;
      customer_id: string | null;
      channel: string;
      subtotal: string;
      discount_amount: string;
      shipping_fee: string;
      tax_amount: string;
      total_amount: string;
    }>(
      `SELECT id, code, status, payment_status, receiver_name, receiver_phone,
              customer_id, channel, subtotal, discount_amount, shipping_fee,
              tax_amount, total_amount
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [orderId],
    );
    const row = order.rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy đơn hàng.');
    if (!['HANDED_OVER', 'DELIVERED', 'COMPLETED'].includes(row.status) || row.payment_status !== 'PAID') {
      throw new ConflictException('Đơn chưa bàn giao/hoàn tất và thanh toán đủ.');
    }
    const existing = await client.query(
      "SELECT 1 FROM invoices WHERE order_id = $1 AND invoice_type = 'ORIGINAL' AND status = 'ISSUED'",
      [row.id],
    );
    if (existing.rowCount) {
      throw new ConflictException('Đơn đã có chứng từ gốc.');
    }
    const items = await client.query<{
      id: string;
      sku_snapshot: string | null;
      name_snapshot: string | null;
      quantity: number;
      unit_price: string;
      discount_amount: string | null;
      tax_amount: string | null;
    }>(
      `SELECT id, sku_snapshot, name_snapshot, quantity, unit_price, discount_amount, tax_amount
       FROM order_items
       WHERE order_id = $1
       ORDER BY id`,
      [row.id],
    );
    if (!items.rows.length) throw new ConflictException('Đơn không có dòng hàng.');
    const snapshot = {
      kind: 'INTERNAL',
      order: row,
      items: items.rows,
      operationKey,
      fingerprint,
    };
    let invoiceId: string;
    let code: string;
    do {
      invoiceId = (
        await client.query<{ id: string }>("SELECT nextval(pg_get_serial_sequence('invoices','id'))::text AS id")
      ).rows[0].id;
      code = `INV${invoiceId}`;
    } while ((await client.query('SELECT 1 FROM invoices WHERE code = $1', [code])).rowCount);

    const issued = await client.query<InvoiceRow>(
      `INSERT INTO invoices(
         id, code, order_id, invoice_type, parent_invoice_id, vat_amount,
         total_amount, discount_amount, issued_at, status, snapshot
       ) VALUES ($1, $2, $3, 'ORIGINAL', NULL, $4, $5, $6, now(), 'ISSUED', $7::jsonb)
       RETURNING id, code, order_id, invoice_type, parent_invoice_id, vat_amount,
                 total_amount, discount_amount, issued_at, status, snapshot`,
      [invoiceId, code, row.id, row.tax_amount, row.total_amount, row.discount_amount, JSON.stringify(snapshot)],
    );
    await client.query(
      `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
       VALUES ($1, 'INVOICE_ISSUED', 'invoices', $2, $3::jsonb)`,
      [actorId, invoiceId, JSON.stringify({ code, orderId: row.id, invoiceType: 'ORIGINAL', parentId: null })],
    );
    return this.view(issued.rows[0]);
  }
}
