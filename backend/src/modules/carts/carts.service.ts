import { BadRequestException, ConflictException, ForbiddenException, Injectable,
  NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { RBAC_GRAPH_LOCK_KEY } from '../rbac/rbac.service';

export interface CartIdentity { customerId: string | null; actorUserId: string | null; token: string; guest: boolean }
const guestPattern = /^[A-Za-z0-9_-]{43}$/;
export function guestCartToken(cookie:string|undefined):string|null {
  const supplied=cookie?.split(';').map(part=>part.trim()).find(part=>part.startsWith('ecobike_cart='))?.slice('ecobike_cart='.length);
  return supplied&&guestPattern.test(supplied)?supplied:null;
}
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const guestCsrf = (token: string) => createHmac('sha256', token)
  .update('ecobike-cart-csrf-v1').digest('base64url');

@Injectable()
export class CartsService {
  constructor(private readonly database: DatabaseService,
    private readonly transactions: TransactionService,
    private readonly sessions: SessionService) {}

  async identity(cookie: string | undefined, createGuest: boolean): Promise<CartIdentity> {
    const sessionToken = this.sessions.tokenFromCookie(cookie);
    if (sessionToken) {
      const session = await this.sessions.me(sessionToken);
      if (session.sessionScope !== 'FULL') throw new ForbiddenException('Phiên không được dùng giỏ hàng.');
      const customer = await this.database.query<{ id: string }>(
        'SELECT id FROM customers WHERE user_id=$1', [session.user.id]);
      if (!customer.rows[0]) throw new ForbiddenException('Tài khoản chưa có hồ sơ khách hàng.');
      return { customerId: customer.rows[0].id, actorUserId: session.user.id, token: sessionToken, guest: false };
    }
    const supplied = guestCartToken(cookie);
    if (supplied && guestPattern.test(supplied)) {
      const existing = await this.database.query<{ expired: boolean }>(`
        SELECT expires_at<=now() AS expired FROM carts WHERE guest_token_hash=$1`,
        [tokenHash(supplied)]);
      if (!existing.rows[0]?.expired) {
        return { customerId: null, actorUserId: null, token: supplied, guest: true };
      }
    }
    if (!createGuest) throw new UnauthorizedException('Mở giỏ hàng trước khi thay đổi.');
    return { customerId: null, actorUserId: null, token: randomBytes(32).toString('base64url'), guest: true };
  }

  async requireIdentityOnClient(client: PoolClient, identity: CartIdentity, lock = false, cartId?: string) {
    if (identity.guest) {
      const found = await client.query(`SELECT id FROM carts WHERE customer_id IS NULL
        AND guest_token_hash=$1 AND expires_at>clock_timestamp()
        AND ($2::bigint IS NULL OR id=$2)`, [tokenHash(identity.token), cartId ?? null]);
      if (!found.rowCount) throw new UnauthorizedException('Giỏ khách đã hết hạn hoặc không còn thuộc trình duyệt này.');
      return;
    }
    if (!identity.actorUserId || !identity.customerId) throw new UnauthorizedException('Phiên không hợp lệ.');
    if (lock) {
      await client.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))', [RBAC_GRAPH_LOCK_KEY]);
      await client.query('SELECT id FROM users WHERE id=$1 FOR SHARE', [identity.actorUserId]);
    }
    await this.sessions.requireFullSessionOnClient(client, identity.token, identity.actorUserId);
    const owner = await client.query(`SELECT c.id FROM customers c JOIN users u ON u.id=c.user_id
      WHERE c.id=$1 AND c.user_id=$2 AND u.status='ACTIVE' AND NOT u.must_change_password
      AND ($3::bigint IS NULL OR EXISTS(SELECT 1 FROM carts k WHERE k.id=$3 AND k.customer_id=c.id))
      ${lock ? 'FOR SHARE OF c' : ''}`, [identity.customerId, identity.actorUserId, cartId ?? null]);
    if (!owner.rowCount) throw new ForbiddenException('Tài khoản không còn quyền dùng giỏ khách hàng này.');
  }

  csrf(identity: CartIdentity) {
    return identity.guest ? guestCsrf(identity.token) :
      createHmac('sha256', identity.token).update('ecobike-csrf-v1').digest('base64url');
  }

  requireCsrf(identity: CartIdentity, value: string | undefined) {
    const expected = Buffer.from(this.csrf(identity));
    const actual = Buffer.from(value ?? '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new ForbiddenException('CSRF không hợp lệ.');
    }
  }

  private async cart(client: PoolClient, identity: CartIdentity) {
    if (identity.guest) {
      const hash = tokenHash(identity.token);
      await client.query(`INSERT INTO carts(guest_token_hash,expires_at)
        VALUES ($1,now()+interval '30 days')
        ON CONFLICT (guest_token_hash) WHERE guest_token_hash IS NOT NULL DO NOTHING`, [hash]);
      const result = await client.query<{ id: string }>(`SELECT id FROM carts
        WHERE guest_token_hash=$1 AND expires_at>now() FOR UPDATE`, [hash]);
      if (!result.rows[0]) throw new UnauthorizedException('Giỏ khách đã hết hạn.');
      return result.rows[0].id;
    }
    await client.query(`INSERT INTO carts(customer_id) VALUES ($1)
      ON CONFLICT (customer_id) WHERE customer_id IS NOT NULL DO NOTHING`, [identity.customerId]);
    const result = await client.query<{ id: string }>(
      'SELECT id FROM carts WHERE customer_id=$1 FOR UPDATE', [identity.customerId]);
    return result.rows[0].id;
  }

  private async existingCart(identity: CartIdentity) {
    const result = identity.guest
      ? await this.database.query<{ id: string }>(`SELECT id FROM carts
          WHERE guest_token_hash=$1 AND expires_at>now()`, [tokenHash(identity.token)])
      : await this.database.query<{ id: string }>(
          'SELECT id FROM carts WHERE customer_id=$1', [identity.customerId]);
    return result.rows[0]?.id ?? null;
  }

  async read(identity: CartIdentity) {
    const id = await this.existingCart(identity);
    const rows = id ? await this.database.query<{
      id: string; sku: string; name: string; quantity: number; list_price: string;
      available: number; status: string; image_url: string | null;
    }>(`SELECT ci.id,p.sku,p.name,ci.quantity,p.list_price,p.status,
      GREATEST(COALESCE(v.available_quantity,0),0)::int AS available,
      (SELECT pi.image_url FROM product_images pi WHERE pi.product_id=p.id AND pi.storage_key NOT LIKE 'reference:%'
        ORDER BY pi.is_primary DESC,pi.sort_order,pi.id LIMIT 1) AS image_url
      FROM cart_items ci JOIN products p ON p.id=ci.product_id
      LEFT JOIN v_inventory v ON v.product_id=p.id
      WHERE ci.cart_id=$1 ORDER BY ci.id`, [id]) : { rows: [] };
    const items = rows.rows.map((row) => ({ id: row.id, sku: row.sku, name: row.name,
      quantity: row.quantity, unitPrice: row.list_price, available: row.available,
      canCheckout: row.status === 'ACTIVE' && row.available >= row.quantity,
      imageUrl: row.image_url,
      lineTotal: this.formatCents(this.cents(row.list_price) * BigInt(row.quantity)) }));
    const subtotal = this.formatCents(items.reduce((sum, item) =>
      sum + this.cents(item.lineTotal), 0n));
    return { items, subtotal, guest:identity.guest, canCheckout: items.length > 0 && items.every((item) => item.canCheckout),
      csrfToken: this.csrf(identity), note: 'Giá và tồn sẽ được kiểm tra lại khi đặt hàng; giỏ không giữ hàng.' };
  }

  private cents(amount: string) {
    const [whole, fraction = ''] = amount.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  }

  private formatCents(value: bigint) {
    return `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`;
  }

  async set(identity: CartIdentity, sku: string, quantity: number) {
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(sku) || !Number.isInteger(quantity) ||
      quantity < 1 || quantity > 100) throw new BadRequestException('SKU hoặc số lượng không hợp lệ.');
    await this.transactions.run(async (client) => {
      if (!identity.guest) await this.requireIdentityOnClient(client, identity, true);
      const cartId = await this.cart(client, identity);
      await this.requireIdentityOnClient(client, identity, false, cartId);
      const product = await client.query<{ id: string; available: number }>(`
        SELECT p.id,GREATEST(v.available_quantity,0)::int AS available
        FROM products p JOIN v_inventory v ON v.product_id=p.id
        WHERE p.sku=$1 AND p.status='ACTIVE' FOR UPDATE OF p`, [sku]);
      if (!product.rows[0]) throw new NotFoundException('SKU không còn bán.');
      if (product.rows[0].available < quantity) {
        throw new ConflictException('Số lượng yêu cầu vượt tồn khả dụng.');
      }
      await client.query(`INSERT INTO cart_items(cart_id,product_id,quantity) VALUES ($1,$2,$3)
        ON CONFLICT (cart_id,product_id) DO UPDATE SET quantity=EXCLUDED.quantity`,
        [cartId, product.rows[0].id, quantity]);
      await this.requireIdentityOnClient(client, identity, false, cartId);
    });
    return this.read(identity);
  }

  async remove(identity: CartIdentity, sku: string) {
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(sku)) throw new BadRequestException('SKU không hợp lệ.');
    await this.transactions.run(async (client) => {
      if (!identity.guest) await this.requireIdentityOnClient(client, identity, true);
      const cartId = await this.cart(client, identity);
      await this.requireIdentityOnClient(client, identity, false, cartId);
      await client.query(`DELETE FROM cart_items WHERE cart_id=$1
        AND product_id=(SELECT id FROM products WHERE sku=$2)`, [cartId, sku]);
      await this.requireIdentityOnClient(client, identity, false, cartId);
    });
    return this.read(identity);
  }
}
