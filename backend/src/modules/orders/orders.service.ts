import { BadRequestException, ConflictException, Injectable, Logger,
  ServiceUnavailableException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient, QueryResultRow } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { CartsService, type CartIdentity } from '../carts/carts.service';
import { PlaceOrderDto } from './dto/place-order.dto';
import { StockNotificationsService } from '../notifications/stock-notifications.service';
import { PromotionQuoteService, type PromotionEvaluation } from '../promotions/promotion-quote.service';

type Method = 'PICKUP' | 'DELIVERY';
interface Line { id: string; sku: string; name: string; quantity: number;
  unit_price: string; policy_version:string|null; status: string; available: number }

@Injectable()
export class OrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrdersService.name);
  private sweepTimer?: ReturnType<typeof setInterval>;
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService,
    private readonly carts: CartsService,
    private readonly notifications: StockNotificationsService,
    private readonly promotionQuotes: PromotionQuoteService) {}

  onModuleInit() {
    if (process.env.HOLD_SWEEP_ENABLED !== 'true') return;
    this.sweepTimer = setInterval(() => {
      void this.releaseExpiredBatch().catch(() => this.logger.error('Hold expiry sweep failed'));
    }, 60_000);
    this.sweepTimer.unref();
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  private cents(price: string) {
    const [whole, fraction = ''] = price.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  }

  private amount(cents: bigint) {
    return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
  }

  private query<T extends QueryResultRow>(client: PoolClient | undefined,
    sql: string, params: unknown[]) {
    return client ? client.query<T>(sql, params) : this.database.query<T>(sql, params);
  }

  private async cartId(identity: CartIdentity, client?: PoolClient) {
    const result = identity.guest
      ? await this.query<{ id: string }>(client, `SELECT id FROM carts
          WHERE guest_token_hash=$1 AND expires_at>now()`,
          [createHash('sha256').update(identity.token).digest('hex')])
      : await this.query<{ id: string }>(client, 'SELECT id FROM carts WHERE customer_id=$1',
          [identity.customerId]);
    return result.rows[0]?.id ?? null;
  }

  private async lines(cartId: string, client?: PoolClient) {
    const result = await this.query<Line>(client, `SELECT p.id,p.sku,p.name,p.list_price AS unit_price,p.warranty_policy_version AS policy_version,
      p.status,ci.quantity,COALESCE(i.quantity_on_hand-i.reserved_quantity-
      i.quarantine_quantity,0)::int AS available
      FROM cart_items ci JOIN products p ON p.id=ci.product_id
      LEFT JOIN inventories i ON i.product_id=p.id WHERE ci.cart_id=$1 ORDER BY p.id`, [cartId]);
    return result.rows;
  }

  private pricing(lines: Line[], method: Method, promoEval: PromotionEvaluation | null = null) {
    if (lines.length === 0) throw new BadRequestException('Giỏ hàng đang trống.');
    const unavailable = lines.find((line) => line.status !== 'ACTIVE' ||
      line.available < line.quantity || line.quantity <= 0);
    if (unavailable) throw new ConflictException('Giỏ có sản phẩm ngừng bán hoặc không đủ tồn.');
    const subtotalCents = lines.reduce((sum, line) =>
      sum + this.cents(line.unit_price) * BigInt(line.quantity), 0n);
    const discountCents = promoEval ? this.cents(promoEval.discountAmount) : 0n;
    const taxSetting = process.env.CHECKOUT_TAX_RATE_PERCENT;
    const deliverySetting = process.env.CHECKOUT_DELIVERY_FEE_VND;
    if (process.env.NODE_ENV === 'production' &&
      (taxSetting === undefined || deliverySetting === undefined)) {
      throw new ServiceUnavailableException('Chính sách thuế và phí giao hàng chưa được cấu hình.');
    }
    const taxRate = Number(taxSetting ?? '0');
    const deliveryFee = Number(deliverySetting ?? '0');
    if (!Number.isInteger(taxRate) || taxRate < 0 || taxRate > 100 ||
      !Number.isSafeInteger(deliveryFee) || deliveryFee < 0) {
      throw new ServiceUnavailableException('Chính sách thuế hoặc phí giao hàng không hợp lệ.');
    }
    const shippingCents = method === 'DELIVERY' ? BigInt(deliveryFee) * 100n : 0n;
    const eligibleSet = new Set(promoEval?.eligibleProductIds ?? []);
    const eligibleLines = discountCents > 0n ? lines.filter((l) => eligibleSet.has(l.id)) : [];
    const eligibleTotalCents = eligibleLines.reduce(
      (sum, l) => sum + this.cents(l.unit_price) * BigInt(l.quantity),
      0n,
    );
    const lastEligibleId = eligibleLines.length > 0 ? eligibleLines[eligibleLines.length - 1].id : null;
    let allocatedDiscountCents = 0n;
    const pricedItems = lines.map((line) => {
      const lineCents = this.cents(line.unit_price) * BigInt(line.quantity);
      let lineDiscount = 0n;
      if (discountCents > 0n && eligibleSet.has(line.id) && eligibleTotalCents > 0n) {
        lineDiscount =
          line.id === lastEligibleId
            ? discountCents - allocatedDiscountCents
            : (discountCents * lineCents) / eligibleTotalCents;
        allocatedDiscountCents += lineDiscount;
      }
      const taxableCents = lineCents - lineDiscount;
      const lineTax = ((taxableCents * BigInt(taxRate) + 5000n) / 10000n) * 100n;
      return { sku: line.sku, name: line.name, quantity: line.quantity,
        unitPrice: line.unit_price, lineTotal: this.amount(lineCents),
        taxAmount: this.amount(lineTax) };
    });
    const taxCents = pricedItems.reduce((sum, item) =>
      sum + this.cents(item.taxAmount), 0n);
    const quote = { fulfillmentMethod: method,
      items: pricedItems,
      subtotal: this.amount(subtotalCents),
      discountAmount: this.amount(discountCents),
      promotionCode: promoEval?.code ?? null,
      shippingFee: this.amount(shippingCents),
      taxAmount: this.amount(taxCents),
      total: this.amount(subtotalCents - discountCents + shippingCents + taxCents) };
    const quoteHash = createHash('sha256').update(JSON.stringify({
      quote,
      promotionId: promoEval?.id ?? null,
      policyVersions: lines.map((line) => line.policy_version),
    })).digest('hex');
    return { ...quote, quoteHash, note: taxSetting === undefined || deliverySetting === undefined
      ? 'Giá và tồn được kiểm tra lại khi xác nhận. Thuế/phí đang là 0 trong môi trường phát triển; chưa sẵn sàng triển khai.'
      : 'Giá và tồn được kiểm tra lại khi xác nhận; thuế và phí theo cấu hình cửa hàng.' };
  }

  async quote(identity: CartIdentity, method: Method, promotionCode?: string) {
    const trimmedCode = promotionCode?.trim() || null;
    return this.transactions.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.carts.requireIdentityOnClient(client, identity);
      const id = await this.cartId(identity, client);
      if (!id) throw new BadRequestException('Giỏ hàng đang trống.');
      const lines = await this.lines(id, client);
      const promoEval = trimmedCode
        ? await this.promotionQuotes.evaluateOnClient(client, {
            rawCode: trimmedCode,
            channel: 'ONLINE',
            lines: lines.map((l) => ({
              productId: l.id,
              sku: l.sku,
              quantity: l.quantity,
              unitPrice: l.unit_price,
            })),
            lockPromotion: false,
          })
        : null;
      return this.pricing(lines, method, promoEval);
    });
  }

  private async holdMinutes(client: PoolClient) {
    const setting = await client.query<{ setting_value: string }>(`SELECT setting_value
      FROM system_settings WHERE setting_key='HOLD_TTL_MINUTES'`);
    const minutes = Number(setting.rows[0]?.setting_value);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) {
      throw new ConflictException('Cấu hình thời gian giữ hàng không hợp lệ.');
    }
    return minutes;
  }

  private async lockExpiringOrders(client: PoolClient, productIds: string[]) {
    // Match cancellation/issue: lock the affected orders before any inventory.
    // Freeze this set; newly expiring orders are handled by the next pass.
    const orders = await client.query<{ id: string }>(`SELECT o.id::text AS id FROM orders o
      WHERE o.status='PLACED' AND EXISTS (
        SELECT 1 FROM order_items oi JOIN inventory_reservations r ON r.order_item_id=oi.id
        WHERE oi.order_id=o.id AND oi.product_id=ANY($1::bigint[])
          AND r.status='HELD' AND r.expires_at<=clock_timestamp())
      ORDER BY o.id FOR UPDATE OF o`, [productIds]);
    return orders.rows.map((row) => row.id);
  }

  private async releaseExpiredForProduct(client: PoolClient, productId: string, lockedOrderIds: string[]) {
    const expired = await client.query<{ id: string; quantity: number; order_id: string }>(`
      SELECT r.id,r.quantity,oi.order_id FROM inventory_reservations r
      JOIN order_items oi ON oi.id=r.order_item_id
      JOIN orders o ON o.id=oi.order_id
      WHERE oi.product_id=$1 AND r.status='HELD' AND r.expires_at<=clock_timestamp()
        AND o.status='PLACED' AND o.id=ANY($2::bigint[])
      ORDER BY r.id FOR UPDATE OF r`, [productId, lockedOrderIds]);
    if (expired.rows.length === 0) return;
    const ids = expired.rows.map((row) => row.id);
    const released = await client.query<{ quantity: number }>(`
      UPDATE inventory_reservations SET status='RELEASED',released_at=clock_timestamp()
      WHERE id=ANY($1::bigint[]) AND status='HELD' RETURNING quantity`, [ids]);
    const quantity = released.rows.reduce((sum, row) => sum + row.quantity, 0);
    const inventory = await client.query(`UPDATE inventories SET reserved_quantity=reserved_quantity-$2,
      version=version+1 WHERE product_id=$1 AND reserved_quantity>=$2`, [productId, quantity]);
    if (inventory.rowCount !== 1) {
      throw new ConflictException('Tồn giữ hàng không khớp; cần đối soát trước khi đặt tiếp.');
    }
    for (const orderId of new Set(expired.rows.map((row) => row.order_id))) {
      const order = await client.query<{ status: string; payment_status: string;
        expired: boolean }>(`SELECT status,payment_status,hold_expires_at<=clock_timestamp() AS expired
        FROM orders WHERE id=$1 FOR UPDATE`, [orderId]);
      if (order.rows[0]?.status !== 'PLACED' ||
        !order.rows[0].expired) continue;
      const stillHeld = await client.query(`SELECT 1 FROM order_items oi
        JOIN inventory_reservations r ON r.order_item_id=oi.id
        WHERE oi.order_id=$1 AND r.status='HELD' LIMIT 1`, [orderId]);
      if (stillHeld.rowCount) continue;
      const captured = await client.query<{ id: string; amount: string }>(`
        SELECT id,amount FROM payments WHERE order_id=$1 AND status='SUCCESS'
        ORDER BY id FOR UPDATE`, [orderId]);
      if (captured.rows.length || order.rows[0].payment_status !== 'UNPAID') {
        if (!captured.rows.length) throw new ConflictException(
          'Thanh toán chưa đối soát; cần xử lý thủ công trước khi giải phóng giữ hàng.');
        for (const payment of captured.rows) {
          await client.query(`INSERT INTO refunds(order_id,payment_id,amount,status,refund_key)
            VALUES ($1,$2,$3,'PENDING',$4) ON CONFLICT(refund_key) DO NOTHING`,
          [orderId, payment.id, payment.amount, `hold-expired:${orderId}:${payment.id}`]);
        }
        await client.query(`UPDATE orders SET status='CANCEL_REQUESTED',
          cancel_reason='Hold expired; refund pending',version=version+1 WHERE id=$1`, [orderId]);
        await client.query(`INSERT INTO audit_logs(action,entity,entity_id,after_json)
          VALUES ('HOLD_EXPIRED_REFUND_PENDING','orders',$1,$2::json)`,
        [orderId, JSON.stringify({ paymentIds: captured.rows.map((payment) => payment.id) })]);
      } else {
        await client.query(`UPDATE orders SET status='CANCELED',cancel_reason='Hold expired',
          version=version+1 WHERE id=$1`, [orderId]);
      }
    }
  }

  async releaseExpiredBatch(limit = 50, productId: string | null = null) {
    const candidates = await this.database.query<{ product_id: string }>(`
      SELECT DISTINCT oi.product_id FROM inventory_reservations r
      JOIN order_items oi ON oi.id=r.order_item_id
      JOIN orders o ON o.id=oi.order_id
      WHERE r.status='HELD' AND r.expires_at<=now()
        AND o.status='PLACED'
        AND ($2::bigint IS NULL OR oi.product_id=$2)
      ORDER BY oi.product_id LIMIT $1`, [limit, productId]);
    for (const row of candidates.rows) {
      await this.transactions.run(async (client) => {
        const lockedOrderIds = await this.lockExpiringOrders(client, [row.product_id]);
        if (!lockedOrderIds.length) return;
        await client.query(`SELECT product_id FROM inventories
          WHERE product_id=$1 FOR UPDATE`, [row.product_id]);
        await this.releaseExpiredForProduct(client, row.product_id, lockedOrderIds);
        await this.notifications.sync(client, row.product_id);
      });
    }
    return candidates.rows.length;
  }

  async place(identity: CartIdentity, input: PlaceOrderDto, key: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
      throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    }
    const name = input.receiverName.trim();
    const phone = input.receiverPhone.trim();
    const address = input.shippingAddress?.trim() || null;
    const email = input.receiverEmail?.trim().toLowerCase() || null;
    const phoneDigits = phone.replace(/\D/g, '');
    if (!name || !email || phoneDigits.length < 8 || phoneDigits.length > 15 ||
      (input.fulfillmentMethod === 'DELIVERY' && !address) ||
      (input.fulfillmentMethod === 'PICKUP' && address) ||
      (input.fulfillmentMethod === 'DELIVERY' &&
        !['COD', 'BANK_TRANSFER'].includes(input.paymentPreference)) ||
      (input.fulfillmentMethod === 'PICKUP' &&
        !['PAY_AT_PICKUP', 'BANK_TRANSFER'].includes(input.paymentPreference))) {
      throw new BadRequestException('Thông tin nhận hàng hoặc cách thanh toán không hợp lệ.');
    }
    const promoCode = input.promotionCode?.trim().toUpperCase() || null;
    const owner = identity.guest ? `guest:${createHash('sha256').update(identity.token).digest('hex')}`
      : `customer:${identity.customerId}`;
    const checkoutKey = `UC11:${createHash('sha256').update(owner).digest('hex').slice(0, 32)}:${key}`;
    const fingerprint = createHash('sha256').update(JSON.stringify({
      name, phone, address, email, fulfillmentMethod: input.fulfillmentMethod,
      paymentPreference: input.paymentPreference, quoteHash: input.quoteHash,
      ...(promoCode ? { promotionCode: promoCode } : {}),
    })).digest('hex');
    return this.transactions.run(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [checkoutKey]);
      await this.carts.requireIdentityOnClient(client, identity, !identity.guest);
      const previous = await client.query<{ id: string; code: string; status: string;
        payment_status: string; discount_amount: string; promotion_code: string | null;
        total_amount: string; hold_expires_at: Date;
        after_json: { fingerprint: string } }>(`SELECT o.id,o.code,o.status,o.payment_status,
        o.discount_amount,p.code AS promotion_code,o.total_amount,
        o.hold_expires_at,a.after_json FROM orders o
        LEFT JOIN promotions p ON p.id=o.promotion_id
        JOIN audit_logs a
        ON a.entity='orders' AND a.entity_id=o.id AND a.action='CHECKOUT_PLACED'
        WHERE o.checkout_key=$1 LIMIT 1`, [checkoutKey]);
      if (previous.rows[0]) {
        if (previous.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa checkout đã dùng với dữ liệu khác.');
        }
        const order = previous.rows[0];
        return { id: order.id, code: order.code, status: order.status,
          paymentStatus: order.payment_status, discountAmount: order.discount_amount,
          promotionCode: order.promotion_code, total: order.total_amount,
          holdExpiresAt: order.hold_expires_at };
      }
      const cartId = await this.cartId(identity, client);
      if (!cartId) throw new BadRequestException('Giỏ hàng đang trống.');
      await client.query('SELECT id FROM carts WHERE id=$1 FOR UPDATE', [cartId]);
      await this.carts.requireIdentityOnClient(client, identity, false, cartId);
      const lines = await this.lines(cartId, client);
      if (lines.length === 0) throw new BadRequestException('Giỏ hàng đang trống.');
      const expiringOrderIds = await this.lockExpiringOrders(client, lines.map((line) => line.id));
      // Lock promotions before sorted product/inventory rows to match UC48 lock order.
      if (promoCode) {
        await client.query('SELECT id FROM promotions WHERE code=$1 FOR UPDATE', [promoCode]);
      }
      // The cart and inventory rows are locked in stable product order.
      for (const line of lines) {
        const locked = await client.query<Line>(`SELECT p.id,p.sku,p.name,p.list_price AS unit_price,p.warranty_policy_version AS policy_version,
          p.status,$2::int AS quantity,
          (i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity)::int AS available
          FROM products p JOIN inventories i ON i.product_id=p.id
          WHERE p.id=$1 FOR UPDATE OF p,i`, [line.id, line.quantity]);
        if (!locked.rows[0]) throw new ConflictException('Sản phẩm không còn tồn kho.');
        Object.assign(line, locked.rows[0]);
        await this.releaseExpiredForProduct(client, line.id, expiringOrderIds);
        const available = await client.query<{ available: number }>(`
          SELECT (quantity_on_hand-reserved_quantity-quarantine_quantity)::int AS available
          FROM inventories WHERE product_id=$1`, [line.id]);
        line.available = available.rows[0].available;
      }
      const promoEval = promoCode
        ? await this.promotionQuotes.evaluateOnClient(client, {
            rawCode: promoCode,
            channel: 'ONLINE',
            lines: lines.map((l) => ({
              productId: l.id,
              sku: l.sku,
              quantity: l.quantity,
              unitPrice: l.unit_price,
            })),
            lockPromotion: false,
          })
        : null;
      const quote = this.pricing(lines, input.fulfillmentMethod, promoEval);
      if (quote.quoteHash !== input.quoteHash) {
        throw new ConflictException('Báo giá đã thay đổi. Vui lòng xác nhận lại.');
      }
      const minutes = await this.holdMinutes(client);
      const expires = await client.query<{ expires_at: Date }>(
        `SELECT now()+($1::int * interval '1 minute') AS expires_at`, [minutes]);
      const orderId = (await client.query<{ id: string }>(
        `SELECT nextval(pg_get_serial_sequence('orders','id'))::text AS id`)).rows[0].id;
      const code = `ORD${orderId}`;
      const order = await client.query<{ id: string; hold_expires_at: Date }>(`
        INSERT INTO orders(id,code,customer_id,channel,status,payment_status,promotion_id,receiver_name,
          receiver_phone,receiver_email,shipping_address,subtotal,discount_amount,shipping_fee,
          tax_amount,total_amount,placed_at,checkout_key,fulfillment_method,hold_expires_at)
        VALUES ($1,$2,$3,'ONLINE','PLACED','UNPAID',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now(),$14,$15,$16)
        RETURNING id,hold_expires_at`, [orderId, code, identity.customerId, promoEval?.id ?? null, name, phone, email,
        address, quote.subtotal, quote.discountAmount, quote.shippingFee, quote.taxAmount, quote.total,
        checkoutKey, input.fulfillmentMethod, expires.rows[0].expires_at]);
      for (const [index, line] of lines.entries()) {
        const item = await client.query<{ id: string }>(`INSERT INTO order_items(order_id,
          product_id,quantity,unit_price,discount_amount,tax_amount,sku_snapshot,
          name_snapshot,policy_version) VALUES ($1,$2,$3,$4,0,$5,$6,$7,$8) RETURNING id`,
        [orderId, line.id, line.quantity, line.unit_price, quote.items[index].taxAmount,
          line.sku, line.name, line.policy_version]);
        await client.query(`UPDATE inventories SET reserved_quantity=reserved_quantity+$2,
          version=version+1 WHERE product_id=$1`, [line.id, line.quantity]);
        await this.notifications.sync(client, line.id);
        await client.query(`INSERT INTO inventory_reservations(order_item_id,quantity,status,
          expires_at,operation_key) VALUES ($1,$2,'HELD',$3,$4)`,
        [item.rows[0].id, line.quantity, expires.rows[0].expires_at,
          `${checkoutKey}:${line.id}`]);
      }
      await client.query(`INSERT INTO audit_logs(action,entity,entity_id,after_json)
        VALUES ('CHECKOUT_PLACED','orders',$1,$2::json)`, [orderId,
        JSON.stringify({ fingerprint, paymentPreference: input.paymentPreference,
          quoteHash: input.quoteHash, promotionId: promoEval?.id ?? null,
          promotionCode: quote.promotionCode, discountAmount: quote.discountAmount })]);
      await client.query('DELETE FROM cart_items WHERE cart_id=$1', [cartId]);
      await this.carts.requireIdentityOnClient(client, identity, false, cartId);
      return { id: order.rows[0].id, code, status: 'PLACED', paymentStatus: 'UNPAID',
        discountAmount: quote.discountAmount, promotionCode: quote.promotionCode,
        total: quote.total, holdExpiresAt: order.rows[0].hold_expires_at };
    });
  }
}
