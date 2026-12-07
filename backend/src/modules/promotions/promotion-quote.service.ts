import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { CartsService, type CartIdentity } from '../carts/carts.service';
import { PromotionQuoteDto, QuoteLineInputDto } from './promotion-quote.dto';

export type QuoteEvalLine = {
  productId: string;
  sku: string;
  quantity: number;
  unitPrice: string;
};

export type PromotionEvaluation = {
  id: string;
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: string;
  channelScope: string;
  scopeType: 'ALL' | 'SKU';
  subtotal: string;
  eligibleSubtotal: string;
  discountAmount: string;
  finalMerchandise: string;
  eligibleProductIds: string[];
  requiresApproval: false;
  usedCount: number;
  maxUses: number | null;
};

type PromoRow = {
  id: string;
  code: string;
  discount_type: 'PERCENTAGE' | 'FIXED';
  discount_value: string;
  start_date: Date;
  end_date: Date;
  min_order: string | null;
  max_discount: string | null;
  channel_scope: string | null;
  max_uses: number | null;
  stackable: boolean | null;
  status: string | null;
  scope_type: 'ALL' | 'SKU';
  now: Date;
  used_count: number;
};

const MAX_BIGINT = 9223372036854775807n;

export function moneyToCents(price: string): bigint {
  const [whole, fraction = ''] = price.trim().split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
}

export function centsToMoney(cents: bigint): string {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
}

@Injectable()
export class PromotionQuoteService {
  constructor(
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly carts: CartsService,
  ) {}

  async evaluateOnClient(
    client: PoolClient,
    params: {
      rawCode: string;
      channel: 'ONLINE' | 'POS';
      lines: QuoteEvalLine[];
      lockPromotion?: boolean;
    },
  ): Promise<PromotionEvaluation> {
    const code = params.rawCode.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{1,79}$/.test(code)) {
      throw new UnprocessableEntityException('Mã khuyến mãi không hợp lệ hoặc không đủ điều kiện.');
    }
    if (params.lines.length === 0) {
      throw new BadRequestException('Cần ít nhất một sản phẩm để kiểm tra mã khuyến mãi.');
    }

    const promoRes = await client.query<PromoRow>(
      `SELECT p.id::text AS id, p.code, p.discount_type, p.discount_value::text AS discount_value,
              p.start_date, p.end_date, p.min_order::text AS min_order, p.max_discount::text AS max_discount,
              p.channel_scope, p.max_uses, p.stackable, p.status, p.scope_type,
              clock_timestamp() AS now,
              (SELECT count(*)::int FROM orders o
               WHERE o.promotion_id = p.id AND o.status NOT IN ('DRAFT', 'CANCELED')) AS used_count
       FROM promotions p
       WHERE p.code = $1
       ${params.lockPromotion ? 'FOR UPDATE OF p' : ''}`,
      [code],
    );
    const promo = promoRes.rows[0];
    if (!promo || promo.status !== 'ACTIVE') {
      throw new UnprocessableEntityException('Mã khuyến mãi không tồn tại hoặc chưa được kích hoạt.');
    }
    if (promo.stackable) {
      throw new UnprocessableEntityException('Chương trình khuyến mãi không hợp lệ (cộng dồn không được phép).');
    }

    const nowMs = new Date(promo.now).getTime();
    if (nowMs < new Date(promo.start_date).getTime() || nowMs >= new Date(promo.end_date).getTime()) {
      throw new UnprocessableEntityException('Mã khuyến mãi chưa đến thời gian áp dụng hoặc đã hết hạn.');
    }

    const channelScope = (promo.channel_scope ?? 'ALL').toUpperCase();
    if (channelScope !== 'ALL' && channelScope !== params.channel) {
      throw new UnprocessableEntityException('Mã khuyến mãi không áp dụng cho kênh bán hàng này.');
    }

    if (promo.max_uses !== null && promo.used_count >= promo.max_uses) {
      throw new UnprocessableEntityException('Mã khuyến mãi đã hết lượt sử dụng.');
    }

    const subtotalCents = params.lines.reduce(
      (sum, line) => sum + moneyToCents(line.unitPrice) * BigInt(line.quantity),
      0n,
    );
    if (promo.min_order !== null && subtotalCents < moneyToCents(promo.min_order)) {
      throw new UnprocessableEntityException('Giá trị đơn hàng chưa đạt mức tối thiểu để áp dụng mã.');
    }

    let eligibleProductIds: string[] = [];
    let eligibleCents = subtotalCents;
    if (promo.scope_type === 'SKU') {
      const scopedRes = await client.query<{ product_id: string }>(
        'SELECT product_id::text AS product_id FROM promotion_products WHERE promotion_id = $1 ORDER BY product_id ASC',
        [promo.id],
      );
      const allowed = new Set(scopedRes.rows.map((r) => r.product_id));
      eligibleProductIds = params.lines.filter((l) => allowed.has(l.productId)).map((l) => l.productId);
      eligibleCents = params.lines
        .filter((l) => allowed.has(l.productId))
        .reduce((sum, l) => sum + moneyToCents(l.unitPrice) * BigInt(l.quantity), 0n);
      if (eligibleCents <= 0n) {
        throw new UnprocessableEntityException('Mã khuyến mãi không áp dụng cho sản phẩm trong đơn hàng này.');
      }
    } else {
      eligibleProductIds = params.lines.map((l) => l.productId);
    }

    const valueCents = moneyToCents(promo.discount_value);
    let discountCents: bigint;
    if (promo.discount_type === 'PERCENTAGE') {
      discountCents = (eligibleCents * valueCents + 5000n) / 10000n;
    } else {
      discountCents = valueCents;
    }
    if (promo.max_discount !== null) {
      const capCents = moneyToCents(promo.max_discount);
      if (discountCents > capCents) discountCents = capCents;
    }
    if (discountCents > eligibleCents) {
      discountCents = eligibleCents;
    }
    if (discountCents <= 0n) {
      throw new UnprocessableEntityException('Mã khuyến mãi không tạo ra mức giảm hợp lệ cho đơn hàng này.');
    }

    const finalCents = subtotalCents - discountCents;
    return {
      id: promo.id,
      code: promo.code,
      discountType: promo.discount_type,
      discountValue: promo.discount_value,
      channelScope,
      scopeType: promo.scope_type,
      subtotal: centsToMoney(subtotalCents),
      eligibleSubtotal: centsToMoney(eligibleCents),
      discountAmount: centsToMoney(discountCents),
      finalMerchandise: centsToMoney(finalCents),
      eligibleProductIds: Array.from(new Set(eligibleProductIds)),
      requiresApproval: false,
      usedCount: promo.used_count,
      maxUses: promo.max_uses,
    };
  }

  private async resolveExplicitLines(client: PoolClient, items: QuoteLineInputDto[]): Promise<QuoteEvalLine[]> {
    const resolved: QuoteEvalLine[] = [];
    for (const item of items) {
      const hasId = Boolean(item.productId?.trim());
      const hasSku = Boolean(item.sku?.trim());
      if (hasId === hasSku) {
        throw new BadRequestException('Mỗi dòng hàng cần đúng một định danh productId hoặc sku.');
      }
      let row: { id: string; sku: string; list_price: string; status: string } | undefined;
      if (hasId) {
        const pid = item.productId!.trim();
        if (!/^[1-9]\d{0,18}$/.test(pid) || BigInt(pid) > MAX_BIGINT) {
          throw new BadRequestException('productId không hợp lệ.');
        }
        row = (
          await client.query<{ id: string; sku: string; list_price: string; status: string }>(
            'SELECT id::text AS id, sku, list_price::text AS list_price, status FROM products WHERE id = $1',
            [pid],
          )
        ).rows[0];
      } else {
        const sku = item.sku!.trim();
        row = (
          await client.query<{ id: string; sku: string; list_price: string; status: string }>(
            'SELECT id::text AS id, sku, list_price::text AS list_price, status FROM products WHERE sku = $1',
            [sku],
          )
        ).rows[0];
      }
      if (!row || row.status !== 'ACTIVE') {
        throw new UnprocessableEntityException('Có sản phẩm không tồn tại hoặc đã ngừng bán.');
      }
      resolved.push({
        productId: row.id,
        sku: row.sku,
        quantity: item.quantity,
        unitPrice: row.list_price,
      });
    }
    return resolved;
  }

  private async resolveCartLines(client: PoolClient, identity: CartIdentity): Promise<QuoteEvalLine[]> {
    const cartRes = identity.guest
      ? await client.query<{ id: string }>(
          'SELECT id::text AS id FROM carts WHERE guest_token_hash = $1 AND expires_at > now()',
          [createHash('sha256').update(identity.token).digest('hex')],
        )
      : await client.query<{ id: string }>('SELECT id::text AS id FROM carts WHERE customer_id = $1', [
          identity.customerId,
        ]);
    const cartId = cartRes.rows[0]?.id;
    if (!cartId) {
      throw new BadRequestException('Giỏ hàng đang trống.');
    }
    const rows = await client.query<{ product_id: string; sku: string; quantity: number; unit_price: string }>(
      `SELECT p.id::text AS product_id, p.sku, ci.quantity, p.list_price::text AS unit_price
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.cart_id = $1 AND p.status = 'ACTIVE'
       ORDER BY p.id ASC`,
      [cartId],
    );
    if (rows.rows.length === 0) {
      throw new BadRequestException('Giỏ hàng đang trống hoặc chưa có sản phẩm hợp lệ.');
    }
    return rows.rows.map((r) => ({
      productId: r.product_id,
      sku: r.sku,
      quantity: r.quantity,
      unitPrice: r.unit_price,
    }));
  }

  async quoteFromHttp(cookie: string | undefined, input: PromotionQuoteDto) {
    const sessionToken = this.sessions.tokenFromCookie(cookie);
    let mode: 'STAFF' | 'BUYER';
    let staffActorId: string | null = null;
    let buyerIdentity: CartIdentity | null = null;

    if (sessionToken) {
      const session = await this.sessions.me(sessionToken);
      if (session.sessionScope !== 'FULL') {
        throw new ForbiddenException('Phiên đăng nhập không được phép kiểm tra khuyến mãi.');
      }
      if (session.permissions.includes('UC23')) {
        mode = 'STAFF';
        staffActorId = session.user.id;
      } else {
        buyerIdentity = await this.carts.identity(cookie, false);
        mode = 'BUYER';
      }
    } else {
      buyerIdentity = await this.carts.identity(cookie, false);
      mode = 'BUYER';
    }

    const channel: 'ONLINE' | 'POS' = input.channel ?? (mode === 'STAFF' ? 'POS' : 'ONLINE');
    if (mode === 'BUYER' && channel !== 'ONLINE') {
      throw new ForbiddenException('Người mua chỉ được kiểm tra mã cho kênh ONLINE.');
    }
    if (mode === 'STAFF' && (!input.items || input.items.length === 0)) {
      throw new BadRequestException('Nhân viên kiểm tra báo giá cần cung cấp danh sách sản phẩm.');
    }

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      if (mode === 'STAFF') {
        await this.sessions.requirePermissionOnClient(client, sessionToken, staffActorId!, 'UC23');
        const emp = await client.query(
          "SELECT id FROM employees WHERE user_id = $1 AND status = 'ACTIVE'",
          [staffActorId],
        );
        if (!emp.rowCount) {
          throw new ForbiddenException('Nhân viên không còn hoạt động.');
        }
      }
      const lines =
        input.items && input.items.length > 0
          ? await this.resolveExplicitLines(client, input.items)
          : await this.resolveCartLines(client, buyerIdentity!);

      const evaluation = await this.evaluateOnClient(client, {
        rawCode: input.code,
        channel,
        lines,
        lockPromotion: false,
      });

      return {
        eligible: true,
        channel,
        previewOnly: true,
        ...evaluation,
      };
    });
  }
}
