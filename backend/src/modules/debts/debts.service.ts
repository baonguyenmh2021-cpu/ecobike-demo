import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

interface DebtRow {
  id: string; party_type: string; customer_id: string | null; supplier_id: string | null;
  party_name: string; source_type: string; source_id: string; due_at: string | null;
  total_amount: string; paid_amount: string; outstanding: string; status: string;
  overdue: boolean; total_count: number;
}

@Injectable()
export class DebtsService {
  constructor(private readonly database: DatabaseService) {}

  async list(page: number, partyType: string | null, status: string | null, overdue: boolean | null) {
    if (!Number.isInteger(page) || page < 1) throw new BadRequestException('Trang không hợp lệ.');
    const result = await this.database.query<DebtRow>(`WITH rows AS (
      SELECT d.id,d.party_type,d.customer_id,d.supplier_id,
        COALESCE(c.full_name,s.name) AS party_name,d.source_type,d.source_id,d.due_at,
        d.total_amount,d.paid_amount,d.total_amount-d.paid_amount AS outstanding,d.status,
        (d.due_at IS NOT NULL AND d.due_at < now() AND d.total_amount>d.paid_amount) AS overdue
      FROM debts d LEFT JOIN customers c ON c.id=d.customer_id LEFT JOIN suppliers s ON s.id=d.supplier_id
      WHERE ($1::text IS NULL OR d.party_type=$1)
        AND ($2::text IS NULL OR d.status=$2)
        AND ($3::boolean IS NULL OR (d.due_at IS NOT NULL AND d.due_at < now() AND d.total_amount>d.paid_amount)=$3)
        AND d.paid_amount <= d.total_amount
    ), total AS (SELECT count(*)::int AS total_count FROM rows), page AS (
      SELECT * FROM rows ORDER BY overdue DESC,d.due_at NULLS LAST,d.id DESC LIMIT 20 OFFSET $4
    ) SELECT page.*,total.total_count FROM total LEFT JOIN page ON true`,
    [partyType, status, overdue, (page - 1) * 20]);
    return { page, pageSize: 20, total: result.rows[0]?.total_count ?? 0,
      debts: result.rows.filter((row) => row.id).map((row) => ({
        id: row.id, partyType: row.party_type, partyId: row.customer_id ?? row.supplier_id,
        partyName: row.party_name, sourceType: row.source_type, sourceId: row.source_id,
        dueAt: row.due_at, totalAmount: row.total_amount, paidAmount: row.paid_amount,
        outstanding: row.outstanding, status: row.status, overdue: row.overdue,
      })) };
  }
}
