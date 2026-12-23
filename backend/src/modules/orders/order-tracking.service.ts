import { BadRequestException, ForbiddenException, Injectable,
  UnauthorizedException } from '@nestjs/common';
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { encryptNotification, otpHash, otpMatches } from '../auth/otp-crypto';
import { RequestTrackingDto, VerifyTrackingDto } from './dto/track-order.dto';

const generic = { status: 'IF_MATCHED_CODE_SENT' };
const invalid = 'Mã xác minh không hợp lệ hoặc đã hết hiệu lực.';

@Injectable()
export class OrderTrackingService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService,
    private readonly sessions: SessionService) {}

  private async settings(client: PoolClient) {
    const result = await client.query<{ setting_key: string; setting_value: string }>(`
      SELECT setting_key,setting_value FROM system_settings WHERE setting_key=ANY($1)`,
    [['OTP_TTL_MINUTES', 'OTP_MAX_ATTEMPTS', 'OTP_RESEND_SECONDS', 'OTP_MAX_SENDS']]);
    const values = Object.fromEntries(result.rows.map((row) =>
      [row.setting_key, Number(row.setting_value)]));
    if (['OTP_TTL_MINUTES', 'OTP_MAX_ATTEMPTS', 'OTP_RESEND_SECONDS', 'OTP_MAX_SENDS']
      .some((key) => !Number.isSafeInteger(values[key]) || values[key] <= 0)) {
      throw new Error('Invalid OTP settings');
    }
    return { ttl: values.OTP_TTL_MINUTES, maxAttempts: values.OTP_MAX_ATTEMPTS,
      resendSeconds: values.OTP_RESEND_SECONDS, maxSends: values.OTP_MAX_SENDS };
  }

  async request(input: RequestTrackingDto) {
    const email = input.email.trim().toLowerCase();
    await this.transactions.run(async (client) => {
      const order = await client.query<{ id: string }>(`
        SELECT id FROM orders WHERE code=$1 AND customer_id IS NULL
        AND lower(receiver_email)=$2 FOR UPDATE`, [input.code, email]);
      if (!order.rows[0]) return;
      const orderId = order.rows[0].id;
      const settings = await this.settings(client);
      const previous = await client.query<{ id: string; last_sent_at: Date;
        send_count: number }>(`SELECT id,last_sent_at,send_count FROM password_resets
        WHERE purpose='ORDER_TRACKING' AND subject_type='ORDER' AND subject_id=$1
        AND recipient=$2 AND used_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [orderId, email]);
      const old = previous.rows[0];
      if (old && old.last_sent_at.getTime() + settings.resendSeconds * 1000 > Date.now()) return;
      if (old && old.send_count >= settings.maxSends &&
        old.last_sent_at.getTime() + 24 * 60 * 60_000 > Date.now()) return;
      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      let challengeId: string | undefined = old?.id;
      if (old && old.send_count >= settings.maxSends) {
        await client.query('UPDATE password_resets SET used_at=now() WHERE id=$1', [old.id]);
        await client.query(`UPDATE notifications SET status='CANCELLED'
          WHERE event_key LIKE $1 AND status IN ('PENDING','RETRY')`,
        [`order-tracking:${old.id}:%`]);
        challengeId = undefined;
      }
      if (challengeId) {
        await client.query(`UPDATE password_resets SET token_hash='pending',attempts=0,
          expires_at=now()+($2::int*interval '1 minute'),last_sent_at=now(),
          send_count=send_count+1 WHERE id=$1`, [challengeId, settings.ttl]);
        await client.query(`UPDATE notifications SET status='CANCELLED'
          WHERE event_key LIKE $1 AND status IN ('PENDING','RETRY')`,
        [`order-tracking:${challengeId}:%`]);
      } else {
        const challenge = await client.query<{ id: string }>(`
          INSERT INTO password_resets(purpose,token_hash,expires_at,recipient,
            subject_type,subject_id,last_sent_at,send_count)
          VALUES ('ORDER_TRACKING','pending',now()+($1::int*interval '1 minute'),
            $2,'ORDER',$3,now(),1) RETURNING id`, [settings.ttl, email, orderId]);
        challengeId = challenge.rows[0].id;
      }
      await client.query('UPDATE password_resets SET token_hash=$2 WHERE id=$1',
        [challengeId, otpHash(challengeId, orderId, code, 'ORDER_TRACKING')]);
      await client.query(`INSERT INTO notifications(recipient,channel,title,status,event_key,body)
        VALUES ($1,'EMAIL','Xác minh tra cứu đơn EcoBike','PENDING',$2,$3)`, [email,
        `order-tracking:${challengeId}:${randomUUID()}`,
        encryptNotification(`Mã xác minh tra cứu đơn ${input.code}: ${code}. Mã chỉ dùng một lần.`)]);
    });
    return generic;
  }

  private secret() {
    const value = process.env.OTP_SECRET;
    if (!value || value.length < 32) throw new Error('OTP_SECRET is required');
    return value;
  }

  private access(orderId: string, challengeId: string) {
    const data = Buffer.from(JSON.stringify({ orderId, challengeId,
      expires: Date.now() + 15 * 60_000 })).toString('base64url');
    const signature = createHmac('sha256', this.secret()).update(data).digest('base64url');
    return `${data}.${signature}`;
  }

  cancellationToken(code: string, cookie: string | undefined) {
    return this.actionToken('cancel', code, cookie);
  }

  feedbackToken(code: string, cookie: string | undefined) {
    return this.actionToken('feedback', code, cookie);
  }

  returnToken(code: string, cookie: string | undefined) {
    return this.actionToken('return', code, cookie);
  }

  private actionToken(action: string, code: string, cookie: string | undefined) {
    const session = this.sessions.tokenFromCookie(cookie);
    const guest = cookie?.split(';').map((part) => part.trim())
      .find((part) => part.startsWith('ecobike_order_access='))
      ?.slice('ecobike_order_access='.length);
    const credential = session || guest;
    if (!credential) throw new ForbiddenException('Không thể truy cập đơn.');
    return createHmac('sha256', this.secret())
      .update(`${action}:${code}:${credential}`).digest('base64url');
  }

  requireCancellationToken(code: string, cookie: string | undefined,
    supplied: string | undefined) {
    if (!supplied) throw new ForbiddenException('Thiếu mã bảo vệ thao tác.');
    const expected = Buffer.from(this.cancellationToken(code, cookie));
    const actual = Buffer.from(supplied);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new ForbiddenException('Mã bảo vệ thao tác không hợp lệ.');
    }
  }

  requireFeedbackToken(code: string, cookie: string | undefined,
    supplied: string | undefined) {
    if (!supplied) throw new ForbiddenException('Thiếu mã bảo vệ thao tác.');
    const expected = Buffer.from(this.feedbackToken(code, cookie));
    const actual = Buffer.from(supplied);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new ForbiddenException('Mã bảo vệ thao tác không hợp lệ.');
    }
  }

  requireReturnToken(code: string, cookie: string | undefined,
    supplied: string | undefined) {
    if (!supplied) throw new ForbiddenException('Thiếu mã bảo vệ thao tác.');
    const expected = Buffer.from(this.returnToken(code, cookie));
    const actual = Buffer.from(supplied);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new ForbiddenException('Mã bảo vệ thao tác không hợp lệ.');
    }
  }

  async verify(input: VerifyTrackingDto) {
    const email = input.email.trim().toLowerCase();
    const result = await this.transactions.run(async (client) => {
      const order = await client.query<{ id: string }>(`
        SELECT id FROM orders WHERE code=$1 AND customer_id IS NULL
        AND lower(receiver_email)=$2 FOR UPDATE`, [input.code, email]);
      if (!order.rows[0]) return null;
      const orderId = order.rows[0].id;
      const challenge = await client.query<{ id: string; token_hash: string;
        attempts: number; expires_at: Date }>(`SELECT id,token_hash,attempts,expires_at
        FROM password_resets WHERE purpose='ORDER_TRACKING' AND subject_type='ORDER'
        AND subject_id=$1 AND recipient=$2 AND used_at IS NULL
        ORDER BY id DESC LIMIT 1 FOR UPDATE`, [orderId, email]);
      if (!challenge.rows[0]) return null;
      const row = challenge.rows[0];
      const settings = await this.settings(client);
      if (row.expires_at <= new Date() || row.attempts >= settings.maxAttempts) return null;
      if (!otpMatches(row.id, orderId, input.otp, row.token_hash, 'ORDER_TRACKING')) {
        await client.query('UPDATE password_resets SET attempts=attempts+1 WHERE id=$1', [row.id]);
        return null;
      }
      await client.query(`UPDATE password_resets SET used_at=now(),verified_at=now()
        WHERE id=$1`, [row.id]);
      await client.query(`UPDATE orders SET receiver_email_verified_at=COALESCE(
        receiver_email_verified_at,now()) WHERE id=$1`, [orderId]);
      await client.query(`INSERT INTO audit_logs(action,entity,entity_id)
        VALUES ('ORDER_CONTACT_VERIFIED','orders',$1)`, [orderId]);
      return { orderId, challengeId: row.id };
    });
    if (!result) throw new BadRequestException(invalid);
    return { status: 'VERIFIED', token: this.access(result.orderId, result.challengeId) };
  }

  private async guestAccess(cookie: string | undefined, orderId: string) {
    const token = cookie?.split(';').map((part) => part.trim())
      .find((part) => part.startsWith('ecobike_order_access='))
      ?.slice('ecobike_order_access='.length);
    if (!token) return false;
    const [data, supplied] = token.split('.');
    if (!data || !supplied || !/^[A-Za-z0-9_-]+$/.test(data) ||
      !/^[A-Za-z0-9_-]+$/.test(supplied)) return false;
    const expected = Buffer.from(createHmac('sha256', this.secret())
      .update(data).digest('base64url'));
    const actual = Buffer.from(supplied);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
    let payload: { orderId?: string; challengeId?: string; expires?: number };
    try { payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')); }
    catch { return false; }
    if (payload.orderId !== orderId || !payload.challengeId ||
      !Number.isSafeInteger(payload.expires) || payload.expires! <= Date.now()) return false;
    const challenge = await this.database.query<{ id: string }>(`SELECT p.id FROM password_resets p
      JOIN orders o ON o.id=p.subject_id
      WHERE p.id=$1 AND p.purpose='ORDER_TRACKING' AND p.subject_type='ORDER'
      AND p.subject_id=$2 AND lower(o.receiver_email)=p.recipient
      AND p.used_at IS NOT NULL AND p.verified_at IS NOT NULL`,
    [payload.challengeId, orderId]);
    return challenge.rowCount === 1;
  }

  async detail(code: string, cookie: string | undefined) {
    if (!/^[A-Za-z0-9-]{3,60}$/.test(code)) throw new ForbiddenException('Không thể truy cập đơn.');
    const order = await this.database.query<{ id: string; customer_id: string | null;
      code: string; status: string; payment_status: string; fulfillment_method: string;
      receiver_name: string; receiver_phone: string | null; shipping_address: string | null;
      subtotal: string; discount_amount: string; shipping_fee: string; tax_amount: string;
      total_amount: string; placed_at: Date; hold_expires_at: Date | null;
      bank_transfer_due: string | null }>(`
      SELECT o.id,o.customer_id,o.code,o.status,o.payment_status,o.fulfillment_method,
        o.receiver_name,o.receiver_phone,o.shipping_address,o.subtotal,o.discount_amount,
        o.shipping_fee,o.tax_amount,o.total_amount,o.placed_at,o.hold_expires_at,
        CASE WHEN o.channel='ONLINE' AND checkout.preference='BANK_TRANSFER'
          AND o.status IN ('PLACED','CONFIRMED','PICKED','HANDED_OVER','DELIVERED','COMPLETED')
          AND o.payment_status IN ('UNPAID','PARTIALLY_PAID')
          AND (o.status<>'PLACED' OR o.hold_expires_at>clock_timestamp())
          AND o.total_amount>received.paid_amount
        THEN (o.total_amount-received.paid_amount)::text ELSE NULL END AS bank_transfer_due
      FROM orders o
      LEFT JOIN LATERAL (SELECT a.after_json->>'paymentPreference' AS preference
        FROM audit_logs a WHERE a.entity='orders' AND a.entity_id=o.id
          AND a.action='CHECKOUT_PLACED' ORDER BY a.id DESC LIMIT 1) checkout ON true
      CROSS JOIN LATERAL (SELECT COALESCE(sum(p.amount),0) AS paid_amount
        FROM payments p WHERE p.order_id=o.id AND p.status='SUCCESS') received
      WHERE o.code=$1`, [code]);
    if (!order.rows[0]) throw new ForbiddenException('Không thể truy cập đơn.');
    const row = order.rows[0];
    let allowed = false;
    const sessionToken = this.sessions.tokenFromCookie(cookie);
    if (sessionToken && row.customer_id) {
      try {
        const session = await this.sessions.me(sessionToken);
        if (session.sessionScope === 'FULL') {
          const customer = await this.database.query<{ id: string }>(
            'SELECT id FROM customers WHERE id=$1 AND user_id=$2',
            [row.customer_id, session.user.id]);
          allowed = customer.rowCount === 1;
        }
      } catch (error) {
        if (!(error instanceof UnauthorizedException)) throw error;
      }
    }
    if (!allowed && !row.customer_id) allowed = await this.guestAccess(cookie, row.id);
    if (!allowed) throw new ForbiddenException('Không thể truy cập đơn.');
    const items = await this.database.query<{ sku_snapshot: string; name_snapshot: string;
      quantity: number; unit_price: string; discount_amount: string; tax_amount: string }>(`
      SELECT sku_snapshot,name_snapshot,quantity,unit_price,discount_amount,tax_amount
      FROM order_items WHERE order_id=$1 ORDER BY id`, [row.id]);
    const shipments = await this.database.query<{ status: string; tracking_code: string | null;
      delivered_at: Date | null }>(`SELECT status,tracking_code,delivered_at
      FROM shipments WHERE order_id=$1 ORDER BY id`, [row.id]);
    return { code: row.code, status: row.status, paymentStatus: row.payment_status,
      cancellationToken: this.cancellationToken(code, cookie),
      feedbackToken: this.feedbackToken(code, cookie),
      returnToken: this.returnToken(code, cookie),
      fulfillmentMethod: row.fulfillment_method, receiverName: row.receiver_name,
      receiverPhone: row.receiver_phone, shippingAddress: row.shipping_address,
      subtotal: row.subtotal, discountAmount: row.discount_amount,
      shippingFee: row.shipping_fee, taxAmount: row.tax_amount,
      total: row.total_amount, placedAt: row.placed_at, holdExpiresAt: row.hold_expires_at,
      bankTransfer: row.bank_transfer_due === null ? null : {
        amountDue: row.bank_transfer_due, reference: `ECO ${row.code}`,
      },
      items: items.rows.map((item) => ({ sku: item.sku_snapshot, name: item.name_snapshot,
        quantity: item.quantity, unitPrice: item.unit_price,
        discountAmount: item.discount_amount, taxAmount: item.tax_amount })),
      shipments: shipments.rows.map((shipment) => ({ status: shipment.status,
        trackingCode: shipment.tracking_code, deliveredAt: shipment.delivered_at })) };
  }
}
