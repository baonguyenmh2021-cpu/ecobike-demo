import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { PromotionFieldsDto, PromotionTransitionDto, UpdatePromotionDto } from './promotions.dto';

type PromotionProductItem = { id: string; sku: string; name: string; status: string };
type PromotionRecord = {
  id: string;
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: string;
  startDate: string;
  endDate: string;
  minOrder: string | null;
  maxDiscount: string | null;
  channelScope: 'ALL' | 'ONLINE' | 'POS';
  maxUses: number | null;
  stackable: boolean;
  status: string;
  scopeType: 'ALL' | 'SKU';
  isPublic: boolean;
  version: number;
  usedCount: number;
  productIds: string[];
  products: PromotionProductItem[];
  revision: string;
};

type RawPromotionRow = {
  id: string;
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: string;
  startDate: Date;
  endDate: Date;
  minOrder: string | null;
  maxDiscount: string | null;
  channelScope: string | null;
  maxUses: number | null;
  stackable: boolean | null;
  status: string | null;
  scopeType: 'ALL' | 'SKU';
  isPublic: boolean;
  version: number;
  usedCount: number;
};

const MAX_DECIMAL_CENTS = 999999999999999999n;
const MAX_BIGINT = 9223372036854775807n;

function toCents(raw: string): bigint {
  const [whole, frac = ''] = raw.trim().split('.');
  return BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
}

function formatCents(cents: bigint): string {
  const whole = cents / 100n;
  const frac = (cents % 100n).toString().padStart(2, '0');
  return `${whole}.${frac}`;
}

function parseOptionalMoney(value: string | null | undefined, label: string): { text: string | null; cents: bigint | null } {
  if (value === undefined || value === null) return { text: null, cents: null };
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new BadRequestException(`${label} phải là số thập phân không âm tối đa 2 chữ số lẻ.`);
  }
  const cents = toCents(trimmed);
  if (cents < 0n || cents > MAX_DECIMAL_CENTS) {
    throw new BadRequestException(`${label} vượt quá giới hạn cho phép.`);
  }
  return { text: formatCents(cents), cents };
}

function parsePositiveId(raw: string): string {
  const trimmed = raw.trim();
  if (!/^[1-9]\d{0,18}$/.test(trimmed) || BigInt(trimmed) > MAX_BIGINT) {
    throw new BadRequestException('Mã định danh sản phẩm không hợp lệ.');
  }
  return trimmed;
}

@Injectable()
export class PromotionsService {
  constructor(
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
  ) {}

  private async authorize(client: PoolClient, token: string | null, actor: string, lock = false) {
    await this.sessions.requirePermissionOnClient(client, token, actor, 'UC48');
    const emp = await client.query(
      `SELECT id FROM employees WHERE user_id = $1 AND status = 'ACTIVE' ${lock ? 'FOR SHARE' : ''}`,
      [actor],
    );
    if (!emp.rowCount) {
      throw new ForbiddenException('Nhân viên không còn hoạt động.');
    }
  }

  private async read<T>(token: string | null, actor: string, work: (client: PoolClient) => Promise<T>) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.authorize(client, token, actor);
      return work(client);
    });
  }

  private computeRevision(row: Omit<PromotionRecord, 'revision' | 'products' | 'usedCount'>, operationKey: string): string {
    return createHash('sha256').update(JSON.stringify({ row, operationKey })).digest('hex');
  }

  private async loadPromotion(
    client: PoolClient,
    id: string,
    lock = false,
    overrideOperationKey?: string,
  ): Promise<PromotionRecord> {
    const res = await client.query<RawPromotionRow>(
      `SELECT p.id::text AS id, p.code, p.discount_type AS "discountType",
              p.discount_value::text AS "discountValue", p.start_date AS "startDate", p.end_date AS "endDate",
              p.min_order::text AS "minOrder", p.max_discount::text AS "maxDiscount",
              p.channel_scope AS "channelScope", p.max_uses AS "maxUses",
              p.stackable, p.status, p.scope_type AS "scopeType", p.is_public AS "isPublic", p.version,
              (SELECT count(*)::int FROM orders o WHERE o.promotion_id = p.id AND o.status NOT IN ('DRAFT', 'CANCELED')) AS "usedCount"
       FROM promotions p
       WHERE p.id = $1 ${lock ? 'FOR UPDATE OF p' : ''}`,
      [id],
    );
    const raw = res.rows[0];
    if (!raw) {
      throw new NotFoundException('Không tìm thấy chương trình khuyến mãi.');
    }
    const productsRes = await client.query<PromotionProductItem>(
      `SELECT pr.id::text AS id, pr.sku, pr.name, pr.status
       FROM promotion_products pp
       JOIN products pr ON pr.id = pp.product_id
       WHERE pp.promotion_id = $1
       ORDER BY pp.product_id ASC`,
      [id],
    );
    const priorKey =
      overrideOperationKey ??
      (
        await client.query<{ key: string }>(
          `SELECT after_json->>'operationKey' AS key
           FROM audit_logs
           WHERE action = 'PROMOTION_OPERATION' AND entity = 'promotions' AND entity_id = $1
           ORDER BY id DESC LIMIT 1`,
          [id],
        )
      ).rows[0]?.key ??
      '';
    const productIds = productsRes.rows.map((p) => p.id);
    const base = {
      id: raw.id,
      code: raw.code,
      discountType: raw.discountType,
      discountValue: formatCents(toCents(raw.discountValue)),
      startDate: new Date(raw.startDate).toISOString(),
      endDate: new Date(raw.endDate).toISOString(),
      minOrder: raw.minOrder === null ? null : formatCents(toCents(raw.minOrder)),
      maxDiscount: raw.maxDiscount === null ? null : formatCents(toCents(raw.maxDiscount)),
      channelScope: (raw.channelScope ?? 'ALL') as 'ALL' | 'ONLINE' | 'POS',
      maxUses: raw.maxUses,
      stackable: Boolean(raw.stackable),
      status: raw.status ?? 'DRAFT',
      scopeType: raw.scopeType,
      isPublic: Boolean(raw.isPublic),
      version: raw.version,
      productIds,
    };
    return {
      ...base,
      usedCount: raw.usedCount,
      products: productsRes.rows,
      revision: this.computeRevision(base, priorKey),
    };
  }

  async list(token: string | null, actor: string, q: string, status: string, channel: string, page: number) {
    return this.read(token, actor, async (client) => {
      const offset = (page - 1) * 20;
      const matches = await client.query<{ id: string }>(
        `SELECT p.id::text AS id
         FROM promotions p
         WHERE strpos(lower(p.code), lower($1)) > 0
           AND ($2::text = '' OR p.status = $2)
           AND ($3::text = '' OR p.channel_scope = $3)
         ORDER BY p.id DESC
         LIMIT 20 OFFSET $4`,
        [q, status, channel, offset],
      );
      const countRes = await client.query<{ total: number }>(
        `SELECT count(*)::int AS total
         FROM promotions p
         WHERE strpos(lower(p.code), lower($1)) > 0
           AND ($2::text = '' OR p.status = $2)
           AND ($3::text = '' OR p.channel_scope = $3)`,
        [q, status, channel],
      );
      const promotions: PromotionRecord[] = [];
      for (const row of matches.rows) {
        promotions.push(await this.loadPromotion(client, row.id));
      }
      return { total: countRes.rows[0].total, page, pageSize: 20, promotions };
    });
  }

  async options(token: string | null, actor: string, q: string) {
    return this.read(token, actor, async (client) => {
      const res = await client.query<PromotionProductItem>(
        `SELECT id::text AS id, sku, name, status
         FROM products
         WHERE strpos(lower(sku || ' ' || name), lower($1)) > 0
         ORDER BY id ASC
         LIMIT 50`,
        [q],
      );
      return { products: res.rows };
    });
  }

  async detail(token: string | null, actor: string, id: string) {
    return this.read(token, actor, (client) => this.loadPromotion(client, id));
  }

  private validateFields(input: PromotionFieldsDto) {
    const code = input.code.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{1,79}$/.test(code)) {
      throw new BadRequestException('Mã khuyến mãi chỉ gồm chữ in hoa, số, gạch ngang hoặc gạch dưới (2-80 ký tự).');
    }
    if (input.stackable !== false) {
      throw new BadRequestException('Không hỗ trợ cộng dồn khuyến mãi (stackable phải là false).');
    }
    const discountStr = input.discountValue.trim();
    if (!/^\d+(\.\d{1,2})?$/.test(discountStr)) {
      throw new BadRequestException('Giá trị giảm phải là số thập phân tối đa 2 chữ số lẻ.');
    }
    const discountCents = toCents(discountStr);
    if (discountCents <= 0n || discountCents > MAX_DECIMAL_CENTS) {
      throw new BadRequestException('Giá trị giảm phải lớn hơn 0.');
    }
    if (input.discountType === 'PERCENTAGE' && discountCents > 10000n) {
      throw new BadRequestException('Mức giảm phần trăm không được vượt quá 100%.');
    }
    const start = new Date(input.startDate);
    const end = new Date(input.endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
      throw new BadRequestException('Thời gian kết thúc phải sau thời gian bắt đầu.');
    }
    const minOrder = parseOptionalMoney(input.minOrder, 'Đơn tối thiểu');
    const maxDiscount = parseOptionalMoney(input.maxDiscount, 'Mức giảm tối đa');
    if (input.discountType === 'FIXED' && maxDiscount.cents !== null && maxDiscount.cents < discountCents) {
      throw new BadRequestException('Mức giảm tối đa không được nhỏ hơn giá trị giảm cố định.');
    }
    const maxUses = input.maxUses === undefined || input.maxUses === null ? null : input.maxUses;
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses <= 0)) {
      throw new BadRequestException('Số lượt sử dụng tối đa phải là số nguyên dương.');
    }
    const rawIds = input.productIds ?? [];
    const productIds = Array.from(new Set(rawIds.map(parsePositiveId))).sort((a, b) =>
      BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0,
    );
    if (input.scopeType === 'ALL' && productIds.length > 0) {
      throw new BadRequestException('Phạm vi toàn danh mục không được gắn danh sách SKU riêng.');
    }
    if (input.scopeType === 'SKU' && productIds.length === 0) {
      throw new BadRequestException('Phạm vi theo SKU bắt buộc chọn ít nhất một sản phẩm.');
    }
    return {
      code,
      discountType: input.discountType,
      discountValue: formatCents(discountCents),
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      minOrder: minOrder.text,
      maxDiscount: maxDiscount.text,
      channelScope: input.channelScope,
      maxUses,
      stackable: false,
      scopeType: input.scopeType,
      isPublic: input.isPublic,
      productIds,
    };
  }

  private validateUuidKey(key: string): string {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
      throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    }
    return `UC48:${key.toLowerCase()}`;
  }

  private validateReason(reason: string): string {
    const trimmed = reason.trim();
    if (trimmed.length < 5 || trimmed.length > 1000 || /[\x00-\x1f\x7f]/.test(trimmed)) {
      throw new BadRequestException('Cần lý do thao tác hợp lệ (5-1000 ký tự).');
    }
    return trimmed;
  }

  private async lockAndVerifyProducts(client: PoolClient, productIds: string[]) {
    if (!productIds.length) return;
    const found = await client.query<{ id: string }>(
      'SELECT id::text AS id FROM products WHERE id = ANY($1::bigint[]) ORDER BY id ASC FOR SHARE',
      [productIds],
    );
    if (found.rows.length !== productIds.length) {
      throw new BadRequestException('Có sản phẩm được chọn không tồn tại trong danh mục.');
    }
  }

  async save(
    token: string | null,
    actor: string,
    input: PromotionFieldsDto | UpdatePromotionDto,
    key: string,
    id: string | null,
  ) {
    const operationKey = this.validateUuidKey(key);
    const fields = this.validateFields(input);
    const edit = id ? (input as UpdatePromotionDto) : null;
    const reason = edit ? this.validateReason(edit.reason) : null;
    const payload = { id, ...fields, ...(edit ? { expectedRevision: edit.expectedRevision, reason } : {}) };
    const fingerprint = createHash('sha256').update(JSON.stringify({ actor, payload })).digest('hex');

    try {
      return await this.tx.run(async (client) => {
        await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
        await this.authorize(client, token, actor, true);

        const prior = await client.query<{ after_json: { fingerprint: string; result: PromotionRecord } }>(
          `SELECT after_json FROM audit_logs
           WHERE action = 'PROMOTION_OPERATION' AND entity = 'promotions' AND after_json->>'operationKey' = $1
           ORDER BY id DESC LIMIT 1`,
          [operationKey],
        );
        if (prior.rows[0]) {
          if (prior.rows[0].after_json.fingerprint !== fingerprint) {
            throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
          }
          return prior.rows[0].after_json.result;
        }

        const before = id ? await this.loadPromotion(client, id, true) : null;
        if (before && before.revision !== edit!.expectedRevision) {
          throw new ConflictException('Chương trình khuyến mãi đã thay đổi; tải lại trước khi sửa.');
        }
        if (before && fields.maxUses !== null && fields.maxUses < before.usedCount) {
          throw new ConflictException('Số lượt sử dụng tối đa không được nhỏ hơn số lượt đã dùng.');
        }
        if (
          before &&
          before.code === fields.code &&
          before.discountType === fields.discountType &&
          before.discountValue === fields.discountValue &&
          before.startDate === fields.startDate &&
          before.endDate === fields.endDate &&
          before.minOrder === fields.minOrder &&
          before.maxDiscount === fields.maxDiscount &&
          before.channelScope === fields.channelScope &&
          before.maxUses === fields.maxUses &&
          before.scopeType === fields.scopeType &&
          before.isPublic === fields.isPublic &&
          JSON.stringify(before.productIds) === JSON.stringify(fields.productIds)
        ) {
          throw new ConflictException('Chưa có thay đổi để lưu.');
        }

        await this.lockAndVerifyProducts(client, fields.productIds);

        let savedId = id;
        if (!id) {
          const inserted = await client.query<{ id: string }>(
            `INSERT INTO promotions (
               code, discount_type, discount_value, start_date, end_date,
               min_order, channel_scope, max_uses, stackable, status,
               scope_type, is_public, max_discount, version
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,'DRAFT',$9,$10,$11,1)
             RETURNING id::text AS id`,
            [
              fields.code,
              fields.discountType,
              fields.discountValue,
              fields.startDate,
              fields.endDate,
              fields.minOrder,
              fields.channelScope,
              fields.maxUses,
              fields.scopeType,
              fields.isPublic,
              fields.maxDiscount,
            ],
          );
          savedId = inserted.rows[0].id;
        } else {
          await client.query(
            `UPDATE promotions
             SET code=$2, discount_type=$3, discount_value=$4, start_date=$5, end_date=$6,
                 min_order=$7, channel_scope=$8, max_uses=$9, stackable=false,
                 scope_type=$10, is_public=$11, max_discount=$12, version=version+1
             WHERE id=$1`,
            [
              id,
              fields.code,
              fields.discountType,
              fields.discountValue,
              fields.startDate,
              fields.endDate,
              fields.minOrder,
              fields.channelScope,
              fields.maxUses,
              fields.scopeType,
              fields.isPublic,
              fields.maxDiscount,
            ],
          );
          await client.query('DELETE FROM promotion_products WHERE promotion_id = $1', [id]);
        }

        if (fields.productIds.length > 0) {
          await client.query(
            `INSERT INTO promotion_products (promotion_id, product_id)
             SELECT $1, unnest($2::bigint[])`,
            [savedId, fields.productIds],
          );
        }

        const result = await this.loadPromotion(client, savedId!, false, operationKey);
        await client.query(
          `INSERT INTO audit_logs (user_id, action, entity, entity_id, before_json, after_json)
           VALUES ($1, 'PROMOTION_OPERATION', 'promotions', $2, $3::jsonb, $4::jsonb)`,
          [
            actor,
            savedId,
            JSON.stringify(before),
            JSON.stringify({ operationKey, fingerprint, payload, kind: id ? 'UPDATE' : 'CREATE', result }),
          ],
        );
        return result;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Mã khuyến mãi đã tồn tại.');
      }
      throw error;
    }
  }

  async transition(
    token: string | null,
    actor: string,
    id: string,
    input: PromotionTransitionDto,
    key: string,
    targetStatus: 'ACTIVE' | 'INACTIVE',
  ) {
    const operationKey = this.validateUuidKey(key);
    const reason = this.validateReason(input.reason);
    const payload = { id, targetStatus, expectedRevision: input.expectedRevision, reason };
    const fingerprint = createHash('sha256').update(JSON.stringify({ actor, payload })).digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorize(client, token, actor, true);

      const prior = await client.query<{ after_json: { fingerprint: string; result: PromotionRecord } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'PROMOTION_OPERATION' AND entity = 'promotions' AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const before = await this.loadPromotion(client, id, true);
      if (before.revision !== input.expectedRevision) {
        throw new ConflictException('Chương trình khuyến mãi đã thay đổi; tải lại trước khi thực hiện.');
      }
      if (before.status === targetStatus) {
        throw new ConflictException(
          targetStatus === 'ACTIVE' ? 'Chương trình khuyến mãi đang ở trạng thái kích hoạt.' : 'Chương trình khuyến mãi đã ngừng áp dụng.',
        );
      }

      if (targetStatus === 'ACTIVE') {
        const nowRes = await client.query<{ now: Date }>('SELECT clock_timestamp() AS now');
        if (new Date(before.endDate).getTime() <= new Date(nowRes.rows[0].now).getTime()) {
          throw new BadRequestException('Không thể kích hoạt chương trình khuyến mãi đã hết hạn.');
        }
        if (before.stackable) {
          throw new BadRequestException('Không thể kích hoạt chương trình cho phép cộng dồn.');
        }
        if (before.scopeType === 'SKU' && before.productIds.length === 0) {
          throw new BadRequestException('Chương trình phạm vi SKU phải có ít nhất một sản phẩm.');
        }
      }

      await client.query(
        'UPDATE promotions SET status = $2, version = version + 1 WHERE id = $1',
        [id, targetStatus],
      );

      const result = await this.loadPromotion(client, id, false, operationKey);
      await client.query(
        `INSERT INTO audit_logs (user_id, action, entity, entity_id, before_json, after_json)
         VALUES ($1, 'PROMOTION_OPERATION', 'promotions', $2, $3::jsonb, $4::jsonb)`,
        [
          actor,
          id,
          JSON.stringify(before),
          JSON.stringify({
            operationKey,
            fingerprint,
            payload,
            kind: targetStatus === 'ACTIVE' ? 'ACTIVATE' : 'DISABLE',
            result,
          }),
        ],
      );
      return result;
    });
  }
}
