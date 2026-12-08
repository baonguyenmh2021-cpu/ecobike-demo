import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import {
  allocateSignedAmount,
  enumerateVietnamMonths,
  ExpenseReadService,
  monthDateBounds,
} from '../reporting/expense-read.service';
import {
  requireActiveAccountantOnClient,
  requireActiveOwnerOnClient,
} from '../reporting/owner-report-access';
import { centsToDecimal, decimalToCents } from '../reporting/report-decimal';
import { revenueReportQuery } from '../reporting/revenue-report.query';
import type {
  AdjustExpenseDto,
  CloseExpensePeriodDto,
  ConfirmExpenseDto,
} from './expenses.dto';

function parseUuidKey(value: string): string {
  const key = value?.trim() ?? '';
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      key,
    )
  ) {
    throw new BadRequestException('Idempotency-Key phải là UUID hợp lệ.');
  }
  return key.toLowerCase();
}

function validateRealDate(value: string): string {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value < '2000-01-01' ||
    value > '9999-12-31' ||
    Number.isNaN(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException(`Ngày dịch vụ không hợp lệ: ${value}`);
  }
  return value;
}

function validateEvidenceUrl(urlText?: string): string | null {
  if (!urlText) return null;
  const trimmed = urlText.trim();
  if (!trimmed) return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new BadRequestException('Đường dẫn chứng từ không hợp lệ.');
  }
  if (trimmed.startsWith('/assets/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      throw new BadRequestException('URL chứng từ chỉ hỗ trợ https:// hợp lệ.');
    }
    return parsed.href;
  } catch (err) {
    if (err instanceof BadRequestException) throw err;
    throw new BadRequestException('Đường dẫn chứng từ không hợp lệ.');
  }
}

function parseExpenseListQuery(query: Record<string, unknown>) {
  const allowed = ['from', 'to', 'channel', 'page'];
  if (Object.keys(query).some((k) => !allowed.includes(k))) {
    throw new BadRequestException('Bộ lọc chi phí không hợp lệ.');
  }
  return revenueReportQuery(query);
}

export function parseExpensePeriodMonth(month: string): string {
  const trimmed = (month ?? '').trim();
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(trimmed)) {
    throw new BadRequestException('Tháng kỳ chi phí phải theo định dạng YYYY-MM.');
  }
  return trimmed;
}

@Injectable()
export class ExpensesService {
  constructor(
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly expenseRead: ExpenseReadService,
  ) {}

  private async ensureExpenseTablesReady(client: PoolClient) {
    if (!(await this.expenseRead.hasExpenseStorage(client))) {
      throw new ConflictException(
        'Cơ sở dữ liệu hiện tại chưa bật lưu trữ chi phí 60 bảng (002_expenses.sql).',
      );
    }
  }

  private async requireReadAccessOnClient(
    client: PoolClient,
    token: string | null,
    actor: string,
  ) {
    await this.sessions.requireFullSessionOnClient(client, token, actor);

    try {
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC41');
      await requireActiveAccountantOnClient(client, actor, 'Denied');
      return;
    } catch {
      // check UC44 or UC59 next
    }

    try {
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC44');
      return;
    } catch {
      // check UC59 next
    }

    try {
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC59');
      await requireActiveOwnerOnClient(client, actor, 'Denied');
      return;
    } catch {
      throw new ForbiddenException(
        'Chỉ Kế toán (UC41/UC44) hoặc Owner (UC59) mới được xem chứng từ chi phí vận hành.',
      );
    }
  }

  private async lockPeriodClosuresAsc(
    client: PoolClient,
    months: string[],
  ): Promise<
    Map<
      string,
      {
        id: string;
        periodMonth: string;
        status: 'OPEN' | 'CLOSED';
        version: number;
      }
    >
  > {
    const uniqueSorted = [...new Set(months)].sort();
    const map = new Map<
      string,
      { id: string; periodMonth: string; status: 'OPEN' | 'CLOSED'; version: number }
    >();

    for (const month of uniqueSorted) {
      await client.query(
        'INSERT INTO expense_period_closures(period_month) VALUES ($1) ON CONFLICT (period_month) DO NOTHING',
        [month],
      );
      const locked = (
        await client.query<{
          id: string;
          periodMonth: string;
          status: 'OPEN' | 'CLOSED';
          version: number;
        }>(
          `SELECT id::text AS id,
                  period_month AS "periodMonth",
                  status,
                  version
           FROM expense_period_closures
           WHERE period_month = $1
           FOR UPDATE`,
          [month],
        )
      ).rows[0];
      map.set(month, locked);
    }

    return map;
  }

  private async refreshOpenPeriodTotal(client: PoolClient, periodMonth: string) {
    await client.query(
      `UPDATE expense_period_closures
       SET total_expense_amount = COALESCE(
             (SELECT sum(scheduled_amount) FROM expense_allocations WHERE period_month = $1),
             0
           ),
           version = version + 1
       WHERE period_month = $1
         AND status = 'OPEN'`,
      [periodMonth],
    );
  }

  private async loadExpenseDetailOnClient(client: PoolClient, expenseId: string) {
    const header = (
      await client.query<{
        id: string;
        code: string;
        sourceType: string;
        sourceId: string;
        sourceLine: string;
        expenseCategory: string;
        channelScope: 'ONLINE' | 'POS' | 'SHARED';
        documentRef: string;
        evidenceUrl: string | null;
        description: string;
        amount: string;
        status: string;
        version: number;
        correctionOfId: string | null;
        createdBy: string;
        confirmedBy: string;
        confirmedByUsername: string;
        confirmedAt: Date;
      }>(
        `SELECT oe.id::text AS id,
                oe.code,
                oe.source_type AS "sourceType",
                oe.source_id::text AS "sourceId",
                oe.source_line AS "sourceLine",
                oe.expense_category AS "expenseCategory",
                oe.channel_scope AS "channelScope",
                oe.document_ref AS "documentRef",
                oe.evidence_url AS "evidenceUrl",
                oe.description,
                oe.amount::text AS amount,
                oe.status,
                oe.version,
                oe.correction_of_id::text AS "correctionOfId",
                oe.created_by::text AS "createdBy",
                oe.confirmed_by::text AS "confirmedBy",
                u.username AS "confirmedByUsername",
                oe.confirmed_at AS "confirmedAt"
         FROM operating_expenses oe
         JOIN users u ON u.id = oe.confirmed_by
         WHERE oe.id = $1`,
        [expenseId],
      )
    ).rows[0];

    if (!header) {
      throw new NotFoundException('Không tìm thấy chứng từ chi phí.');
    }

    const allocations = (
      await client.query<{
        id: string;
        lineNo: number;
        serviceDate: string;
        periodMonth: string;
        scheduledAmount: string;
        onlineAmount: string;
        posAmount: string;
        unallocatedAmount: string;
        allocationStatus: string;
        periodStatus: string;
        version: number;
      }>(
        `SELECT ea.id::text AS id,
                ea.schedule_line_no AS "lineNo",
                ea.service_date::text AS "serviceDate",
                ea.period_month AS "periodMonth",
                ea.scheduled_amount::text AS "scheduledAmount",
                ea.online_amount::text AS "onlineAmount",
                ea.pos_amount::text AS "posAmount",
                ea.unallocated_amount::text AS "unallocatedAmount",
                ea.allocation_status AS "allocationStatus",
                pc.status AS "periodStatus",
                ea.version
         FROM expense_allocations ea
         JOIN expense_period_closures pc ON pc.id = ea.period_closure_id
         WHERE ea.expense_id = $1
         ORDER BY ea.schedule_line_no ASC`,
        [expenseId],
      )
    ).rows;

    const adjustments = (
      await client.query<{
        id: string;
        code: string;
        amount: string;
        documentRef: string;
        description: string;
        confirmedAt: Date;
      }>(
        `SELECT id::text AS id,
                code,
                amount::text AS amount,
                document_ref AS "documentRef",
                description,
                confirmed_at AS "confirmedAt"
         FROM operating_expenses
         WHERE correction_of_id = $1
         ORDER BY id ASC`,
        [expenseId],
      )
    ).rows;

    return { ...header, allocations, adjustments };
  }

  list(actor: string, token: string | null, query: Record<string, unknown>) {
    const q = parseExpenseListQuery(query);
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.requireReadAccessOnClient(client, token, actor);
      await this.ensureExpenseTablesReady(client);

      const projection = await this.expenseRead.readPeriodSummaryOnClient(
        client,
        q,
        q.page,
        20,
      );

      const totalVouchers = Number(
        (
          await client.query<{ count: string }>(
            `SELECT count(DISTINCT oe.id) AS count
             FROM operating_expenses oe
             JOIN expense_allocations ea ON ea.expense_id = oe.id
             WHERE ea.service_date >= $1::date
               AND ea.service_date < $2::date
               AND ($3::text = 'ALL' OR oe.channel_scope = $3 OR oe.channel_scope = 'SHARED')`,
            [q.from, q.to, q.channel],
          )
        ).rows[0].count,
      );

      const vouchers = (
        await client.query<{
          id: string;
          code: string;
          expenseCategory: string;
          channelScope: 'ONLINE' | 'POS' | 'SHARED';
          documentRef: string;
          description: string;
          amount: string;
          status: string;
          version: number;
          correctionOfId: string | null;
          confirmedAt: Date;
        }>(
          `WITH scoped AS (
             SELECT DISTINCT oe.id
             FROM operating_expenses oe
             JOIN expense_allocations ea ON ea.expense_id = oe.id
             WHERE ea.service_date >= $1::date
               AND ea.service_date < $2::date
               AND ($3::text = 'ALL' OR oe.channel_scope = $3 OR oe.channel_scope = 'SHARED')
           )
           SELECT oe.id::text AS id,
                  oe.code,
                  oe.expense_category AS "expenseCategory",
                  oe.channel_scope AS "channelScope",
                  oe.document_ref AS "documentRef",
                  oe.description,
                  oe.amount::text AS amount,
                  oe.status,
                  oe.version,
                  oe.correction_of_id::text AS "correctionOfId",
                  oe.confirmed_at AS "confirmedAt"
           FROM operating_expenses oe
           JOIN scoped s ON s.id = oe.id
           ORDER BY oe.confirmed_at DESC, oe.id DESC
           LIMIT $4 OFFSET $5`,
          [q.from, q.to, q.channel, 20, (q.page - 1) * 20],
        )
      ).rows;

      return {
        from: q.from,
        to: q.to,
        channel: q.channel,
        page: q.page,
        pageSize: 20,
        totalVouchers,
        vouchers,
        summary: projection,
      };
    });
  }

  detail(actor: string, token: string | null, expenseId: string) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.requireReadAccessOnClient(client, token, actor);
      await this.ensureExpenseTablesReady(client);
      return this.loadExpenseDetailOnClient(client, expenseId);
    });
  }

  periods(actor: string, token: string | null, query: Record<string, unknown>) {
    const q = parseExpenseListQuery(query);
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.requireReadAccessOnClient(client, token, actor);
      await this.ensureExpenseTablesReady(client);

      const monthsList = enumerateVietnamMonths(q.from, q.to).slice(0, 24);
      const closures = (
        await client.query<{
          id: string;
          periodMonth: string;
          status: 'OPEN' | 'CLOSED';
          version: number;
          onlineSale: string;
          posSale: string;
          totalExpense: string;
          closedAt: Date | null;
        }>(
          `SELECT id::text AS id,
                  period_month AS "periodMonth",
                  status,
                  version,
                  online_sale_amount::text AS "onlineSale",
                  pos_sale_amount::text AS "posSale",
                  total_expense_amount::text AS "totalExpense",
                  closed_at AS "closedAt"
           FROM expense_period_closures
           WHERE period_month = ANY($1::char(7)[])`,
          [monthsList],
        )
      ).rows;
      const closureMap = new Map(closures.map((c) => [c.periodMonth, c]));

      const periods = [];
      for (const month of monthsList) {
        const existing = closureMap.get(month);
        if (existing?.status === 'CLOSED') {
          periods.push({
            id: existing.id,
            periodMonth: month,
            status: 'CLOSED' as const,
            version: existing.version,
            onlineSale: existing.onlineSale,
            posSale: existing.posSale,
            totalExpense: existing.totalExpense,
            closedAt: existing.closedAt,
          });
        } else {
          const live = await this.expenseRead.readMonthlySaleWeightOnClient(client, month);
          const scheduled = (
            await client.query<{ total: string }>(
              `SELECT COALESCE(sum(scheduled_amount), 0)::text AS total
               FROM expense_allocations
               WHERE period_month = $1`,
              [month],
            )
          ).rows[0].total;
          periods.push({
            id: existing?.id ?? null,
            periodMonth: month,
            status: 'OPEN' as const,
            version: existing?.version ?? 0,
            onlineSale: live.onlineSale,
            posSale: live.posSale,
            totalExpense: scheduled,
            closedAt: null,
          });
        }
      }

      return { from: q.from, to: q.to, periods };
    });
  }

  confirmExpense(
    actor: string,
    token: string | null,
    body: ConfirmExpenseDto,
    rawKey: string,
  ) {
    const operationKey = parseUuidKey(rawKey);
    const totalCents = decimalToCents(body.amount);
    if (totalCents <= 0n) {
      throw new BadRequestException('Tổng tiền chứng từ chi phí phải > 0.');
    }

    const scheduleLines = body.schedule.map((line, index) => {
      const date = validateRealDate(line.serviceDate);
      const lineCents = decimalToCents(line.amount);
      if (lineCents <= 0n) {
        throw new BadRequestException(
          `Dòng phân bổ #${index + 1} phải có số tiền dương.`,
        );
      }
      return {
        lineNo: index + 1,
        serviceDate: date,
        periodMonth: date.slice(0, 7),
        cents: lineCents,
        amount: centsToDecimal(lineCents),
      };
    });

    const sumCents = scheduleLines.reduce((acc, row) => acc + row.cents, 0n);
    if (sumCents !== totalCents) {
      throw new BadRequestException(
        'Tổng lịch ghi nhận dịch vụ phải khớp chính xác tổng tiền chứng từ chi phí.',
      );
    }

    const evidenceUrl = validateEvidenceUrl(body.evidenceUrl);
    const sourceLine = (body.sourceLine || 'MAIN').trim();
    const digest = createHash('sha256')
      .update(
        JSON.stringify({
          mode: 'CONFIRM',
          sourceType: body.sourceType,
          sourceId: body.sourceId ?? null,
          sourceLine,
          expenseCategory: body.expenseCategory,
          channelScope: body.channelScope,
          documentRef: body.documentRef,
          evidenceUrl,
          description: body.description,
          amount: centsToDecimal(totalCents),
          schedule: scheduleLines.map((s) => [s.serviceDate, s.amount]),
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC41');
      await requireActiveAccountantOnClient(
        client,
        actor,
        'Chỉ Kế toán đang hoạt động (ACCOUNTANT, phiên FULL, quyền UC41) mới được xác nhận chứng từ chi phí.',
      );
      await this.ensureExpenseTablesReady(client);

      const existingOp = (
        await client.query<{ id: string; payloadDigest: string }>(
          `SELECT id::text AS id, payload_digest AS "payloadDigest"
           FROM operating_expenses
           WHERE operation_key = $1`,
          [operationKey],
        )
      ).rows[0];
      if (existingOp) {
        if (existingOp.payloadDigest !== digest) {
          throw new ConflictException(
            'Idempotency-Key đã được dùng cho chứng từ chi phí khác.',
          );
        }
        return this.loadExpenseDetailOnClient(client, existingOp.id);
      }

      if (!body.sourceId && body.sourceType !== 'ACCOUNTING_VOUCHER') {
        throw new BadRequestException(
          'Cần sourceId cho loại chứng từ ngoài ACCOUNTING_VOUCHER.',
        );
      }

      const closureMap = await this.lockPeriodClosuresAsc(
        client,
        scheduleLines.map((line) => line.periodMonth),
      );
      for (const [month, closure] of closureMap.entries()) {
        if (closure.status === 'CLOSED') {
          throw new ConflictException(
            `Kỳ ${month} đã chốt sổ; không thể ghi chi phí mới trực tiếp vào kỳ đã đóng.`,
          );
        }
      }

      const resolvedSourceId = body.sourceId
        ? body.sourceId
        : (
            await client.query<{ id: string }>(
              "SELECT nextval('operating_expenses_voucher_seq')::text AS id",
            )
          ).rows[0].id;

      const dupSource = await client.query(
        `SELECT id FROM operating_expenses
         WHERE source_type = $1 AND source_id = $2 AND source_line = $3`,
        [body.sourceType, resolvedSourceId, sourceLine],
      );
      if (dupSource.rowCount) {
        throw new ConflictException(
          'Chứng từ chi phí nguồn này đã được xác nhận trước đó.',
        );
      }

      const code = `EXP-${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`;
      const inserted = (
        await client.query<{ id: string }>(
          `INSERT INTO operating_expenses(
             code, source_type, source_id, source_line, expense_category, channel_scope,
             document_ref, evidence_url, description, amount, status, version,
             created_by, confirmed_by, confirmed_at, operation_key, payload_digest
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10, 'CONFIRMED', 1,
             $11, $11, clock_timestamp(), $12, $13
           ) RETURNING id::text AS id`,
          [
            code,
            body.sourceType,
            resolvedSourceId,
            sourceLine,
            body.expenseCategory,
            body.channelScope,
            body.documentRef,
            evidenceUrl,
            body.description,
            centsToDecimal(totalCents),
            actor,
            operationKey,
            digest,
          ],
        )
      ).rows[0];

      const monthWeights = new Map<string, { online: bigint; pos: bigint }>();
      for (const month of closureMap.keys()) {
        if (body.channelScope === 'SHARED') {
          const w = await this.expenseRead.readMonthlySaleWeightOnClient(client, month);
          monthWeights.set(month, {
            online: decimalToCents(w.onlineSale),
            pos: decimalToCents(w.posSale),
          });
        } else {
          monthWeights.set(month, { online: 0n, pos: 0n });
        }
      }

      for (const line of scheduleLines) {
        const w = monthWeights.get(line.periodMonth) ?? { online: 0n, pos: 0n };
        const split = allocateSignedAmount(
          line.cents,
          body.channelScope,
          w.online,
          w.pos,
        );
        const closure = closureMap.get(line.periodMonth)!;

        await client.query(
          `INSERT INTO expense_allocations(
             expense_id, schedule_line_no, service_date, period_month,
             scheduled_amount, online_amount, pos_amount, unallocated_amount,
             allocation_status, period_closure_id, version, operation_key
           ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, 1, $11)`,
          [
            inserted.id,
            line.lineNo,
            line.serviceDate,
            line.periodMonth,
            line.amount,
            centsToDecimal(split.onlineCents),
            centsToDecimal(split.posCents),
            centsToDecimal(split.unallocatedCents),
            split.status,
            closure.id,
            `${operationKey}:line:${line.lineNo}`,
          ],
        );
      }

      for (const month of closureMap.keys()) {
        await this.refreshOpenPeriodTotal(client, month);
      }

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'EXPENSE_CONFIRMED', 'operating_expenses', $2, $3::jsonb)`,
        [
          actor,
          inserted.id,
          JSON.stringify({
            code,
            category: body.expenseCategory,
            channelScope: body.channelScope,
            amount: centsToDecimal(totalCents),
            lines: scheduleLines.length,
          }),
        ],
      );

      return this.loadExpenseDetailOnClient(client, inserted.id);
    });
  }

  adjustExpense(
    actor: string,
    token: string | null,
    targetId: string,
    body: AdjustExpenseDto,
    rawKey: string,
  ) {
    const operationKey = parseUuidKey(rawKey);
    const totalCents = decimalToCents(body.amount);
    if (totalCents === 0n) {
      throw new BadRequestException('Số tiền điều chỉnh phải khác 0.');
    }

    const scheduleLines = body.schedule.map((line, index) => {
      const date = validateRealDate(line.serviceDate);
      const lineCents = decimalToCents(line.amount);
      if (lineCents === 0n) {
        throw new BadRequestException(
          `Dòng điều chỉnh #${index + 1} phải khác 0.`,
        );
      }
      return {
        lineNo: index + 1,
        serviceDate: date,
        periodMonth: date.slice(0, 7),
        cents: lineCents,
        amount: centsToDecimal(lineCents),
      };
    });

    if (scheduleLines.reduce((acc, r) => acc + r.cents, 0n) !== totalCents) {
      throw new BadRequestException(
        'Tổng lịch điều chỉnh phải bằng tổng số tiền điều chỉnh.',
      );
    }

    const evidenceUrl = validateEvidenceUrl(body.evidenceUrl);
    const digest = createHash('sha256')
      .update(
        JSON.stringify({
          mode: 'ADJUST',
          targetId,
          expectedVersion: body.expectedVersion,
          channelScope: body.channelScope ?? null,
          documentRef: body.documentRef,
          evidenceUrl,
          description: body.description,
          amount: centsToDecimal(totalCents),
          schedule: scheduleLines.map((s) => [s.serviceDate, s.amount]),
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC41');
      await requireActiveAccountantOnClient(
        client,
        actor,
        'Chỉ Kế toán đang hoạt động (ACCOUNTANT, phiên FULL, quyền UC41) mới được lập điều chỉnh chi phí.',
      );
      await this.ensureExpenseTablesReady(client);

      const existingOp = (
        await client.query<{ id: string; payloadDigest: string }>(
          `SELECT id::text AS id, payload_digest AS "payloadDigest"
           FROM operating_expenses
           WHERE operation_key = $1`,
          [operationKey],
        )
      ).rows[0];
      if (existingOp) {
        if (existingOp.payloadDigest !== digest) {
          throw new ConflictException(
            'Idempotency-Key đã được dùng cho bút toán điều chỉnh khác.',
          );
        }
        return this.loadExpenseDetailOnClient(client, existingOp.id);
      }

      // Lock periods chronologically before locking the target expense row.
      const closureMap = await this.lockPeriodClosuresAsc(
        client,
        scheduleLines.map((l) => l.periodMonth),
      );
      for (const [month, closure] of closureMap.entries()) {
        if (closure.status === 'CLOSED') {
          throw new ConflictException(
            `Kỳ ${month} đã chốt sổ; chỉ được ghi nhận bút toán điều chỉnh vào kỳ đang OPEN.`,
          );
        }
      }

      const target = (
        await client.query<{
          id: string;
          expenseCategory: string;
          channelScope: 'ONLINE' | 'POS' | 'SHARED';
          version: number;
          correctionOfId: string | null;
        }>(
          `SELECT id::text AS id,
                  expense_category AS "expenseCategory",
                  channel_scope AS "channelScope",
                  version,
                  correction_of_id::text AS "correctionOfId"
           FROM operating_expenses
           WHERE id = $1
           FOR UPDATE`,
          [targetId],
        )
      ).rows[0];
      if (!target) {
        throw new NotFoundException('Không tìm thấy chứng từ chi phí gốc.');
      }
      if (target.correctionOfId !== null) {
        throw new ConflictException(
          'Không tạo điều chỉnh chồng lên chính dòng điều chỉnh; hãy tham chiếu chứng từ gốc.',
        );
      }
      if (target.version !== body.expectedVersion) {
        throw new ConflictException(
          'Phiên bản chứng từ gốc đã thay đổi; vui lòng tải lại trước khi lập điều chỉnh.',
        );
      }

      const effectiveChannel = body.channelScope ?? target.channelScope;
      const code = `EXPA-${randomUUID().replaceAll('-', '').slice(0, 9).toUpperCase()}`;
      const inserted = (
        await client.query<{ id: string }>(
          `INSERT INTO operating_expenses(
             code, source_type, source_id, source_line, expense_category, channel_scope,
             document_ref, evidence_url, description, amount, status, version,
             correction_of_id, created_by, confirmed_by, confirmed_at,
             operation_key, payload_digest
           ) VALUES (
             $1, 'EXPENSE_ADJUSTMENT', nextval('operating_expenses_voucher_seq'), 'MAIN',
             $2, $3, $4, $5, $6, $7, 'ADJUSTMENT', 1,
             $8, $9, $9, clock_timestamp(), $10, $11
           ) RETURNING id::text AS id`,
          [
            code,
            target.expenseCategory,
            effectiveChannel,
            body.documentRef,
            evidenceUrl,
            body.description,
            centsToDecimal(totalCents),
            target.id,
            actor,
            operationKey,
            digest,
          ],
        )
      ).rows[0];

      await client.query(
        'UPDATE operating_expenses SET version = version + 1 WHERE id = $1',
        [target.id],
      );

      const monthWeights = new Map<string, { online: bigint; pos: bigint }>();
      for (const month of closureMap.keys()) {
        if (effectiveChannel === 'SHARED') {
          const w = await this.expenseRead.readMonthlySaleWeightOnClient(client, month);
          monthWeights.set(month, {
            online: decimalToCents(w.onlineSale),
            pos: decimalToCents(w.posSale),
          });
        } else {
          monthWeights.set(month, { online: 0n, pos: 0n });
        }
      }

      for (const line of scheduleLines) {
        const w = monthWeights.get(line.periodMonth) ?? { online: 0n, pos: 0n };
        const split = allocateSignedAmount(line.cents, effectiveChannel, w.online, w.pos);
        const closure = closureMap.get(line.periodMonth)!;

        await client.query(
          `INSERT INTO expense_allocations(
             expense_id, schedule_line_no, service_date, period_month,
             scheduled_amount, online_amount, pos_amount, unallocated_amount,
             allocation_status, period_closure_id, version, operation_key
           ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, 1, $11)`,
          [
            inserted.id,
            line.lineNo,
            line.serviceDate,
            line.periodMonth,
            line.amount,
            centsToDecimal(split.onlineCents),
            centsToDecimal(split.posCents),
            centsToDecimal(split.unallocatedCents),
            split.status,
            closure.id,
            `${operationKey}:adj-line:${line.lineNo}`,
          ],
        );
      }

      for (const month of closureMap.keys()) {
        await this.refreshOpenPeriodTotal(client, month);
      }

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'EXPENSE_ADJUSTMENT_CREATED', 'operating_expenses', $2, $3::jsonb)`,
        [
          actor,
          inserted.id,
          JSON.stringify({
            code,
            correctionOfId: target.id,
            amount: centsToDecimal(totalCents),
            channelScope: effectiveChannel,
          }),
        ],
      );

      return this.loadExpenseDetailOnClient(client, inserted.id);
    });
  }

  closePeriod(
    actor: string,
    token: string | null,
    rawMonth: string,
    body: CloseExpensePeriodDto,
    rawKey: string,
  ) {
    const periodMonth = parseExpensePeriodMonth(rawMonth);
    const operationKey = parseUuidKey(rawKey);
    const { start, nextStart } = monthDateBounds(periodMonth);

    return this.tx.run(async (client) => {
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC41');
      await requireActiveAccountantOnClient(
        client,
        actor,
        'Chỉ Kế toán đang hoạt động (ACCOUNTANT, phiên FULL, quyền UC41) mới được chốt kỳ chi phí.',
      );
      await this.ensureExpenseTablesReady(client);

      const replay = (
        await client.query<{
          id: string;
          periodMonth: string;
          status: 'OPEN' | 'CLOSED';
          version: number;
          onlineSale: string;
          posSale: string;
          totalExpense: string;
          sourceFingerprint: string | null;
          closedAt: Date | null;
        }>(
          `SELECT id::text AS id,
                  period_month AS "periodMonth",
                  status,
                  version,
                  online_sale_amount::text AS "onlineSale",
                  pos_sale_amount::text AS "posSale",
                  total_expense_amount::text AS "totalExpense",
                  source_fingerprint AS "sourceFingerprint",
                  closed_at AS "closedAt"
           FROM expense_period_closures
           WHERE operation_key = $1`,
          [operationKey],
        )
      ).rows[0];
      if (replay) {
        if (replay.periodMonth !== periodMonth) {
          throw new ConflictException(
            'Idempotency-Key đã được dùng để chốt tháng khác.',
          );
        }
        return replay;
      }

      let freshlyInitialized = false;
      const insertedClosure = await client.query<{ id: string }>(
        `INSERT INTO expense_period_closures(period_month)
         VALUES ($1)
         ON CONFLICT (period_month) DO NOTHING
         RETURNING id::text AS id`,
        [periodMonth],
      );
      freshlyInitialized = Boolean(insertedClosure.rowCount);

      const locked = (
        await client.query<{
          id: string;
          periodMonth: string;
          status: 'OPEN' | 'CLOSED';
          version: number;
        }>(
          `SELECT id::text AS id,
                  period_month AS "periodMonth",
                  status,
                  version
           FROM expense_period_closures
           WHERE period_month = $1
           FOR UPDATE`,
          [periodMonth],
        )
      ).rows[0];

      if (locked.status === 'CLOSED') {
        throw new ConflictException(`Kỳ ${periodMonth} đã được chốt trước đó.`);
      }
      if (freshlyInitialized && body.expectedVersion !== 0) {
        throw new ConflictException(
          'Phiên bản kỳ tháng không khớp (kỳ chưa khởi tạo cần expectedVersion = 0).',
        );
      }
      if (!freshlyInitialized && locked.version !== body.expectedVersion) {
        throw new ConflictException(
          'Phiên bản kỳ tháng vừa thay đổi; vui lòng tải lại trước khi chốt kỳ.',
        );
      }

      const weights = await this.expenseRead.readMonthlySaleWeightOnClient(
        client,
        periodMonth,
      );
      if (weights.invalidSales > 0 || weights.undatedSalesInMonth > 0) {
        throw new ConflictException(
          `Không thể chốt kỳ ${periodMonth} khi còn đơn bán hàng chưa hợp lệ (${weights.invalidSales}) hoặc thiếu ngày hoàn tất (${weights.undatedSalesInMonth}).`,
        );
      }

      const onlineSaleCents = decimalToCents(weights.onlineSale);
      const posSaleCents = decimalToCents(weights.posSale);

      const allocRows = (
        await client.query<{
          id: string;
          expenseId: string;
          channelScope: 'ONLINE' | 'POS' | 'SHARED';
          scheduledAmount: string;
        }>(
          `SELECT ea.id::text AS id,
                  ea.expense_id::text AS "expenseId",
                  oe.channel_scope AS "channelScope",
                  ea.scheduled_amount::text AS "scheduledAmount"
           FROM expense_allocations ea
           JOIN operating_expenses oe ON oe.id = ea.expense_id
           WHERE ea.period_month = $1
           ORDER BY ea.id ASC
           FOR UPDATE OF ea`,
          [periodMonth],
        )
      ).rows;

      let totalExpenseCents = 0n;
      const hashEntries: string[] = [];

      for (const row of allocRows) {
        const lineCents = decimalToCents(row.scheduledAmount);
        totalExpenseCents += lineCents;
        const split = allocateSignedAmount(
          lineCents,
          row.channelScope,
          onlineSaleCents,
          posSaleCents,
        );

        await client.query(
          `UPDATE expense_allocations
           SET online_amount = $2,
               pos_amount = $3,
               unallocated_amount = $4,
               allocation_status = 'FROZEN',
               version = version + 1
           WHERE id = $1`,
          [
            row.id,
            centsToDecimal(split.onlineCents),
            centsToDecimal(split.posCents),
            centsToDecimal(split.unallocatedCents),
          ],
        );

        hashEntries.push(
          `${row.id}:${row.expenseId}:${row.scheduledAmount}:${centsToDecimal(split.onlineCents)}:${centsToDecimal(split.posCents)}:${centsToDecimal(split.unallocatedCents)}`,
        );
      }

      const fingerprint = createHash('sha256')
        .update(
          JSON.stringify({
            periodMonth,
            start,
            nextStart,
            onlineSale: weights.onlineSale,
            posSale: weights.posSale,
            totalExpense: centsToDecimal(totalExpenseCents),
            allocations: hashEntries,
          }),
        )
        .digest('hex');

      const closed = (
        await client.query<{
          id: string;
          periodMonth: string;
          status: 'OPEN' | 'CLOSED';
          version: number;
          onlineSale: string;
          posSale: string;
          totalExpense: string;
          sourceFingerprint: string;
          closedAt: Date;
        }>(
          `UPDATE expense_period_closures
           SET status = 'CLOSED',
               online_sale_amount = $2,
               pos_sale_amount = $3,
               total_expense_amount = $4,
               source_fingerprint = $5,
               closed_by = $6,
               closed_at = clock_timestamp(),
               operation_key = $7,
               version = version + 1
           WHERE id = $1
           RETURNING id::text AS id,
                     period_month AS "periodMonth",
                     status,
                     version,
                     online_sale_amount::text AS "onlineSale",
                     pos_sale_amount::text AS "posSale",
                     total_expense_amount::text AS "totalExpense",
                     source_fingerprint AS "sourceFingerprint",
                     closed_at AS "closedAt"`,
          [
            locked.id,
            weights.onlineSale,
            weights.posSale,
            centsToDecimal(totalExpenseCents),
            fingerprint,
            actor,
            operationKey,
          ],
        )
      ).rows[0];

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'EXPENSE_PERIOD_CLOSED', 'expense_period_closures', $2, $3::jsonb)`,
        [
          actor,
          closed.id,
          JSON.stringify({
            periodMonth,
            onlineSale: weights.onlineSale,
            posSale: weights.posSale,
            totalExpense: centsToDecimal(totalExpenseCents),
            allocationsCount: allocRows.length,
          }),
        ],
      );

      return closed;
    });
  }
}
