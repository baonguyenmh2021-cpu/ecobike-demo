import { BadRequestException, Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';

@Controller('customers/me/orders')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC16')
export class OrderHistoryController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  async list(@Req() request: { auth: { user: { id: string } } },
    @Query('month') month?: string, @Query('status') status?: string,
    @Query('page') rawPage?: string) {
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException('Tháng không hợp lệ.');
    }
    if (status && !/^[A-Z_]{2,32}$/.test(status)) {
      throw new BadRequestException('Trạng thái không hợp lệ.');
    }
    if (rawPage && !/^[1-9]\d{0,5}$/.test(rawPage)) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    const page = Number(rawPage ?? 1);
    const start = month ? `${month}-01` : null;
    const result = await this.database.query<{
      code: string; status: string; payment_status: string; total_amount: string;
      placed_at: Date; item_count: number; invoice_code: string | null;
      total_count: number;
    }>(`WITH owned AS (
        SELECT o.id,o.code,o.status,o.payment_status,o.total_amount,o.placed_at
        FROM orders o JOIN customers c ON c.id=o.customer_id
        WHERE c.user_id=$1 AND ($2::date IS NULL OR
          (o.placed_at >= $2::date AND o.placed_at < $2::date + interval '1 month'))
          AND ($3::text IS NULL OR o.status=$3)
      ), total AS (SELECT count(*)::int AS total_count FROM owned),
      page AS (SELECT * FROM owned ORDER BY placed_at DESC,id DESC LIMIT 20 OFFSET $4)
      SELECT p.code,p.status,p.payment_status,p.total_amount,p.placed_at,
        (SELECT COALESCE(sum(quantity),0)::int FROM order_items WHERE order_id=p.id) AS item_count,
        (SELECT code FROM invoices WHERE order_id=p.id AND status='ISSUED'
          ORDER BY issued_at DESC NULLS LAST,id DESC LIMIT 1) AS invoice_code,
        total.total_count FROM total LEFT JOIN page p ON true`,
    [request.auth.user.id, start, status ?? null, (page - 1) * 20]);
    return { page, pageSize: 20, total: result.rows[0]?.total_count ?? 0,
      orders: result.rows.filter((row) => row.code).map((row) => ({
        code: row.code, status: row.status, paymentStatus: row.payment_status,
        total: row.total_amount, placedAt: row.placed_at, itemCount: row.item_count,
        invoiceCode: row.invoice_code,
      })) };
  }
}
