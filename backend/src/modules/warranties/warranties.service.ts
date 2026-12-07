import {
  createHash,
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { SessionService } from '../auth/session.service';
import { encryptNotification, otpHash, otpMatches } from '../auth/otp-crypto';
import type {
  AssessWarrantyDto,
  CreateWarrantyRequestDto,
  EscalateWarrantyExceptionDto,
  ReceiveWarrantyDto,
  StaffCreateWarrantyRequestDto,
  WarrantyGuestChallengeDto,
  WarrantyGuestVerifyDto,
} from './warranties.dto';
import {
  parsePositiveBigint,
  parseUuidKey,
  WarrantiesPolicyService,
} from './warranties-policy.service';

const STAFF_WARRANTY_PERMISSIONS = ['UC33', 'UC34', 'UC35', 'UC36', 'UC37', 'UC57'];
const GENERIC_CHALLENGE = { status: 'IF_MATCHED_CODE_SENT' };

interface UnitOwnerRow {
  vehicle_unit_id: string;
  frame_number: string;
  product_id: string;
  sku: string;
  product_name: string;
  unit_status: string;
  order_id: string | null;
  order_code: string | null;
  order_status: string | null;
  customer_id: string | null;
  owner_email: string | null;
}

@Injectable()
export class WarrantiesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tx: TransactionService,
    private readonly sessions: SessionService,
    private readonly policy: WarrantiesPolicyService,
  ) {}

  private secret(): string {
    const value = process.env.OTP_SECRET;
    if (!value || value.length < 32) {
      throw new Error('OTP_SECRET is required');
    }
    return value;
  }

  private signGuestWarrantyToken(vehicleUnitId: string, challengeId: string): string {
    const data = Buffer.from(
      JSON.stringify({
        vehicleUnitId,
        challengeId,
        expires: Date.now() + 30 * 60_000,
      }),
    ).toString('base64url');
    const sig = createHmac('sha256', this.secret()).update(data).digest('base64url');
    return `${data}.${sig}`;
  }

  private cookieValue(header: string | undefined, name: string): string | null {
    const entry = header
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${name}=`));
    return entry ? entry.slice(name.length + 1) : null;
  }

  private actionToken(vehicleUnitId: string, cookie: string | undefined): string {
    const cred =
      this.sessions.tokenFromCookie(cookie) ||
      this.cookieValue(cookie, 'ecobike_warranty_access') ||
      this.cookieValue(cookie, 'ecobike_order_access');
    if (!cred) {
      throw new ForbiddenException('Thiếu chứng từ xác minh bảo hành.');
    }
    return createHmac('sha256', this.secret())
      .update(`warranty:${vehicleUnitId}:${cred}`)
      .digest('base64url');
  }

  private requireWarrantyActionToken(
    vehicleUnitId: string,
    cookie: string | undefined,
    supplied: string | undefined,
  ) {
    if (!supplied) {
      throw new ForbiddenException('Thiếu mã bảo vệ thao tác bảo hành.');
    }
    const expected = Buffer.from(this.actionToken(vehicleUnitId, cookie));
    const actual = Buffer.from(supplied);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new ForbiddenException('Mã bảo vệ thao tác bảo hành không hợp lệ.');
    }
  }

  private async trySession(token: string | null) {
    if (!token) return null;
    try {
      return await this.sessions.me(token);
    } catch (error) {
      if (error instanceof UnauthorizedException) return null;
      throw error;
    }
  }

  private async otpSettings(client: PoolClient) {
    const res = await client.query<{ setting_key: string; setting_value: string }>(
      `SELECT setting_key, setting_value
       FROM system_settings
       WHERE setting_key = ANY($1)`,
      [['OTP_TTL_MINUTES', 'OTP_MAX_ATTEMPTS', 'OTP_RESEND_SECONDS', 'OTP_MAX_SENDS']],
    );
    const map = Object.fromEntries(res.rows.map((r) => [r.setting_key, Number(r.setting_value)]));
    return {
      ttl: Number.isSafeInteger(map.OTP_TTL_MINUTES) ? map.OTP_TTL_MINUTES : 5,
      maxAttempts: Number.isSafeInteger(map.OTP_MAX_ATTEMPTS) ? map.OTP_MAX_ATTEMPTS : 5,
      resendSeconds: Number.isSafeInteger(map.OTP_RESEND_SECONDS) ? map.OTP_RESEND_SECONDS : 60,
      maxSends: Number.isSafeInteger(map.OTP_MAX_SENDS) ? map.OTP_MAX_SENDS : 3,
    };
  }

  private async verifyGuestWarrantyCookie(
    cookie: string | undefined,
    vehicleUnitId: string,
    orderId: string | null,
  ): Promise<boolean> {
    const warrantyCookie = this.cookieValue(cookie, 'ecobike_warranty_access');
    if (warrantyCookie) {
      const [data, supplied] = warrantyCookie.split('.');
      if (data && supplied && /^[A-Za-z0-9_-]+$/.test(data) && /^[A-Za-z0-9_-]+$/.test(supplied)) {
        const expected = Buffer.from(
          createHmac('sha256', this.secret()).update(data).digest('base64url'),
        );
        const actual = Buffer.from(supplied);
        if (actual.length === expected.length && timingSafeEqual(actual, expected)) {
          try {
            const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
              vehicleUnitId?: string;
              challengeId?: string;
              expires?: number;
            };
            if (
              payload.vehicleUnitId === vehicleUnitId &&
              payload.challengeId &&
              Number.isSafeInteger(payload.expires) &&
              payload.expires! > Date.now()
            ) {
              const check = await this.db.query(
                `SELECT 1 FROM password_resets
                 WHERE id = $1
                   AND purpose = 'WARRANTY_LOOKUP'
                   AND subject_type = 'VEHICLE_UNIT'
                   AND subject_id = $2
                   AND used_at IS NOT NULL
                   AND verified_at IS NOT NULL`,
                [payload.challengeId, vehicleUnitId],
              );
              if (check.rowCount === 1) return true;
            }
          } catch {
            // Fall through to check order cookie.
          }
        }
      }
    }

    const orderCookie = this.cookieValue(cookie, 'ecobike_order_access');
    if (orderCookie && orderId) {
      const [data, supplied] = orderCookie.split('.');
      if (data && supplied && /^[A-Za-z0-9_-]+$/.test(data) && /^[A-Za-z0-9_-]+$/.test(supplied)) {
        const expected = Buffer.from(
          createHmac('sha256', this.secret()).update(data).digest('base64url'),
        );
        const actual = Buffer.from(supplied);
        if (actual.length === expected.length && timingSafeEqual(actual, expected)) {
          try {
            const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
              orderId?: string;
              challengeId?: string;
              expires?: number;
            };
            if (
              payload.orderId === orderId &&
              payload.challengeId &&
              Number.isSafeInteger(payload.expires) &&
              payload.expires! > Date.now()
            ) {
              const check = await this.db.query(
                `SELECT 1 FROM password_resets p
                 JOIN orders o ON o.id = p.subject_id
                 WHERE p.id = $1
                   AND p.purpose = 'ORDER_TRACKING'
                   AND p.subject_type = 'ORDER'
                   AND p.subject_id = $2
                   AND lower(o.receiver_email) = p.recipient
                   AND p.used_at IS NOT NULL
                   AND p.verified_at IS NOT NULL`,
                [payload.challengeId, orderId],
              );
              if (check.rowCount === 1) return true;
            }
          } catch {
            return false;
          }
        }
      }
    }

    return false;
  }

  private async resolveUnitOwnershipContext(
    query: { vehicleUnitId?: string; frameNumber?: string; orderCode?: string },
  ): Promise<UnitOwnerRow | null> {
    const res = await this.db.query<UnitOwnerRow>(
      `SELECT vu.id::text AS vehicle_unit_id,
              vu.frame_number,
              p.id::text AS product_id,
              p.sku,
              p.name AS product_name,
              vu.status AS unit_status,
              ord.id::text AS order_id,
              ord.code AS order_code,
              ord.status AS order_status,
              ord.customer_id::text AS customer_id,
              COALESCE(ord.receiver_email, c.email, u.email) AS owner_email
       FROM vehicle_units vu
       JOIN products p ON p.id = vu.product_id
       LEFT JOIN LATERAL (
         SELECT o.id, o.code, o.status, o.customer_id, o.receiver_email
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE oi.vehicle_unit_id = vu.id
           AND o.status NOT IN ('DRAFT', 'CANCELED')
         ORDER BY o.id DESC
         LIMIT 1
       ) ord ON true
       LEFT JOIN customers c ON c.id = ord.customer_id
       LEFT JOIN users u ON u.id = c.user_id
       WHERE ($1::bigint IS NULL OR vu.id = $1::bigint)
         AND ($2::text IS NULL OR upper(vu.frame_number) = upper($2::text))
         AND ($3::text IS NULL OR ord.code = $3::text)
       ORDER BY vu.id DESC
       LIMIT 1`,
      [query.vehicleUnitId ?? null, query.frameNumber ?? null, query.orderCode ?? null],
    );
    return res.rows[0] ?? null;
  }

  private async authorizeVehicleCaller(
    unit: UnitOwnerRow | null,
    cookie: string | undefined,
    csrf: string | undefined,
    warrantyToken: string | undefined,
    requireWriteProof: boolean,
  ): Promise<{ actorUserId: string | null; isStaff: boolean }> {
    const token = this.sessions.tokenFromCookie(cookie);
    const session = await this.trySession(token);

    if (
      session &&
      session.sessionScope === 'FULL' &&
      session.permissions.some((p) => STAFF_WARRANTY_PERMISSIONS.includes(p))
    ) {
      if (!unit) {
        throw new NotFoundException('Không tìm thấy xe theo thông tin yêu cầu.');
      }
      if (requireWriteProof) {
        this.sessions.requireCsrf(token, csrf);
      }
      return { actorUserId: session.user.id, isStaff: true };
    }

    if (!unit) {
      throw new ForbiddenException('Không đủ căn cứ xác minh quyền xem/gửi bảo hành xe này.');
    }

    let allowed = false;
    if (session && session.sessionScope === 'FULL' && unit.customer_id) {
      const cust = await this.db.query(
        'SELECT 1 FROM customers WHERE id = $1 AND user_id = $2 LIMIT 1',
        [unit.customer_id, session.user.id],
      );
      allowed = cust.rowCount === 1;
    }

    if (!allowed) {
      allowed = await this.verifyGuestWarrantyCookie(
        cookie,
        unit.vehicle_unit_id,
        unit.order_id,
      );
    }

    if (!allowed) {
      throw new ForbiddenException(
        'Không đủ căn cứ tra cứu bảo hành; số khung một mình không đủ làm xác thực.',
      );
    }

    if (requireWriteProof) {
      const supplied = warrantyToken ?? csrf;
      if (
        session &&
        session.sessionScope === 'FULL' &&
        csrf &&
        csrf !== this.actionToken(unit.vehicle_unit_id, cookie)
      ) {
        this.sessions.requireCsrf(token, csrf);
      } else {
        this.requireWarrantyActionToken(unit.vehicle_unit_id, cookie, supplied);
      }
    }

    return {
      actorUserId: session && session.sessionScope === 'FULL' ? session.user.id : null,
      isStaff: false,
    };
  }

  private async authorizeStaffOnClient(
    client: PoolClient,
    token: string | null,
    actor: string,
    allowedPermissions: string[],
  ) {
    const session = await this.sessions.requireFullSessionOnClient(client, token, actor);
    const effective = (
      await client.query<{ code: string }>(
        `WITH RECURSIVE role_tree(id) AS (
           SELECT $1::bigint
           UNION
           SELECT ri.parent_role_id
           FROM role_inheritance ri
           JOIN role_tree rt ON ri.role_id = rt.id
         )
         SELECT DISTINCT p.code
         FROM role_permissions rp
         JOIN permissions p ON p.id = rp.permission_id
         JOIN role_tree rt ON rt.id = rp.role_id`,
        [session.role_id],
      )
    ).rows.map((r) => r.code);

    if (!allowedPermissions.some((p) => effective.includes(p))) {
      throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ bảo hành này.');
    }
    const employeeId = await this.policy.resolveActiveEmployee(client, actor, false);
    return { employeeId, permissions: effective };
  }

  async guestChallenge(input: WarrantyGuestChallengeDto) {
    if (!input.frameNumber?.trim() && !input.orderCode?.trim()) {
      throw new BadRequestException('Cần nhập số khung xe hoặc mã đơn hàng cùng email.');
    }
    const email = input.email.trim().toLowerCase();

    await this.tx.run(async (client) => {
      const unit = (
        await client.query<{ vehicle_unit_id: string; frame_number: string; owner_email: string | null }>(
          `SELECT vu.id::text AS vehicle_unit_id,
                  vu.frame_number,
                  COALESCE(ord.receiver_email, c.email, u.email) AS owner_email
           FROM vehicle_units vu
           LEFT JOIN LATERAL (
             SELECT o.id, o.code, o.customer_id, o.receiver_email
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
             WHERE oi.vehicle_unit_id = vu.id
               AND o.status NOT IN ('DRAFT', 'CANCELED')
             ORDER BY o.id DESC
             LIMIT 1
           ) ord ON true
           LEFT JOIN customers c ON c.id = ord.customer_id
           LEFT JOIN users u ON u.id = c.user_id
           WHERE ($1::text IS NULL OR upper(vu.frame_number) = upper($1::text))
             AND ($2::text IS NULL OR ord.code = $2::text)
           ORDER BY vu.id DESC
           LIMIT 1`,
          [input.frameNumber?.trim() || null, input.orderCode?.trim() || null],
        )
      ).rows[0];

      if (!unit || !unit.owner_email || unit.owner_email.toLowerCase() !== email) {
        return;
      }

      const settings = await this.otpSettings(client);
      const prev = (
        await client.query<{ id: string; last_sent_at: Date; send_count: number }>(
          `SELECT id::text AS id, last_sent_at, send_count
           FROM password_resets
           WHERE purpose = 'WARRANTY_LOOKUP'
             AND subject_type = 'VEHICLE_UNIT'
             AND subject_id = $1
             AND recipient = $2
             AND used_at IS NULL
           ORDER BY id DESC
           LIMIT 1
           FOR UPDATE`,
          [unit.vehicle_unit_id, email],
        )
      ).rows[0];

      if (prev && prev.last_sent_at.getTime() + settings.resendSeconds * 1000 > Date.now()) {
        return;
      }
      if (
        prev &&
        prev.send_count >= settings.maxSends &&
        prev.last_sent_at.getTime() + 24 * 60 * 60_000 > Date.now()
      ) {
        return;
      }

      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      let challengeId: string | undefined = prev?.id;
      if (prev && prev.send_count >= settings.maxSends) {
        await client.query('UPDATE password_resets SET used_at = now() WHERE id = $1', [prev.id]);
        challengeId = undefined;
      }

      if (challengeId) {
        await client.query(
          `UPDATE password_resets
           SET token_hash = 'pending',
               attempts = 0,
               expires_at = now() + ($2::int * interval '1 minute'),
               last_sent_at = now(),
               send_count = send_count + 1
           WHERE id = $1`,
          [challengeId, settings.ttl],
        );
      } else {
        challengeId = (
          await client.query<{ id: string }>(
            `INSERT INTO password_resets(
               purpose, token_hash, expires_at, recipient,
               subject_type, subject_id, last_sent_at, send_count
             ) VALUES (
               'WARRANTY_LOOKUP', 'pending', now() + ($1::int * interval '1 minute'),
               $2, 'VEHICLE_UNIT', $3, now(), 1
             )
             RETURNING id::text AS id`,
            [settings.ttl, email, unit.vehicle_unit_id],
          )
        ).rows[0].id;
      }

      await client.query('UPDATE password_resets SET token_hash = $2 WHERE id = $1', [
        challengeId,
        otpHash(challengeId, unit.vehicle_unit_id, code, 'WARRANTY_LOOKUP'),
      ]);

      await client.query(
        `INSERT INTO notifications(recipient, channel, title, status, event_key, body)
         VALUES ($1, 'EMAIL', 'Xác minh tra cứu bảo hành EcoBike', 'PENDING', $2, $3)`,
        [
          email,
          `warranty-lookup:${challengeId}:${randomUUID()}`,
          encryptNotification(
            `Mã xác minh tra cứu bảo hành xe khung ${unit.frame_number}: ${code}. Mã chỉ dùng một lần.`,
          ),
        ],
      );
    });

    return GENERIC_CHALLENGE;
  }

  async guestVerify(input: WarrantyGuestVerifyDto) {
    if (!input.frameNumber?.trim() && !input.orderCode?.trim()) {
      throw new BadRequestException('Cần nhập số khung xe hoặc mã đơn hàng cùng email.');
    }
    const email = input.email.trim().toLowerCase();

    const verified = await this.tx.run(async (client) => {
      const unit = (
        await client.query<{ vehicle_unit_id: string; frame_number: string; owner_email: string | null }>(
          `SELECT vu.id::text AS vehicle_unit_id,
                  vu.frame_number,
                  COALESCE(ord.receiver_email, c.email, u.email) AS owner_email
           FROM vehicle_units vu
           LEFT JOIN LATERAL (
             SELECT o.id, o.code, o.customer_id, o.receiver_email
             FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
             WHERE oi.vehicle_unit_id = vu.id
               AND o.status NOT IN ('DRAFT', 'CANCELED')
             ORDER BY o.id DESC
             LIMIT 1
           ) ord ON true
           LEFT JOIN customers c ON c.id = ord.customer_id
           LEFT JOIN users u ON u.id = c.user_id
           WHERE ($1::text IS NULL OR upper(vu.frame_number) = upper($1::text))
             AND ($2::text IS NULL OR ord.code = $2::text)
           ORDER BY vu.id DESC
           LIMIT 1`,
          [input.frameNumber?.trim() || null, input.orderCode?.trim() || null],
        )
      ).rows[0];

      if (!unit || !unit.owner_email || unit.owner_email.toLowerCase() !== email) {
        return null;
      }

      const challenge = (
        await client.query<{ id: string; token_hash: string; attempts: number; expires_at: Date }>(
          `SELECT id::text AS id, token_hash, attempts, expires_at
           FROM password_resets
           WHERE purpose = 'WARRANTY_LOOKUP'
             AND subject_type = 'VEHICLE_UNIT'
             AND subject_id = $1
             AND recipient = $2
             AND used_at IS NULL
           ORDER BY id DESC
           LIMIT 1
           FOR UPDATE`,
          [unit.vehicle_unit_id, email],
        )
      ).rows[0];

      if (!challenge) return null;
      const settings = await this.otpSettings(client);
      if (challenge.expires_at <= new Date() || challenge.attempts >= settings.maxAttempts) {
        return null;
      }

      if (
        !otpMatches(
          challenge.id,
          unit.vehicle_unit_id,
          input.otp.trim(),
          challenge.token_hash,
          'WARRANTY_LOOKUP',
        )
      ) {
        await client.query('UPDATE password_resets SET attempts = attempts + 1 WHERE id = $1', [
          challenge.id,
        ]);
        return null;
      }

      await client.query(
        'UPDATE password_resets SET used_at = now(), verified_at = now() WHERE id = $1',
        [challenge.id],
      );
      await client.query(
        `INSERT INTO audit_logs(action, entity, entity_id)
         VALUES ('WARRANTY_LOOKUP_VERIFIED', 'warranties', $1)`,
        [unit.vehicle_unit_id],
      );
      return {
        vehicleUnitId: unit.vehicle_unit_id,
        frameNumber: unit.frame_number,
        challengeId: challenge.id,
      };
    });

    if (!verified) {
      throw new BadRequestException('Mã xác minh bảo hành không hợp lệ hoặc đã hết hạn.');
    }

    return {
      status: 'VERIFIED',
      frameNumber: verified.frameNumber,
      token: this.signGuestWarrantyToken(verified.vehicleUnitId, verified.challengeId),
    };
  }

  async listCustomerWarranties(token: string | null, actor: string) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC18');
      const cust = (
        await client.query<{ id: string }>(
          'SELECT id::text AS id FROM customers WHERE user_id = $1 LIMIT 1',
          [actor],
        )
      ).rows[0];
      if (!cust) {
        return { warranties: [], requests: [] };
      }

      const warranties = (
        await client.query<{
          id: string;
          vehicle_unit_id: string;
          frame_number: string;
          sku: string;
          product_name: string;
          policy_version: string;
          start_date: string;
          end_date: string;
          battery_warranty_end: string | null;
          motor_warranty_end: string | null;
          status: string;
          order_code: string | null;
        }>(
          `SELECT w.id::text AS id,
                  w.vehicle_unit_id::text AS vehicle_unit_id,
                  vu.frame_number,
                  p.sku,
                  p.name AS product_name,
                  w.policy_version,
                  w.start_date::text AS start_date,
                  w.end_date::text AS end_date,
                  w.battery_warranty_end::text AS battery_warranty_end,
                  w.motor_warranty_end::text AS motor_warranty_end,
                  w.status,
                  o.code AS order_code
           FROM warranties w
           JOIN vehicle_units vu ON vu.id = w.vehicle_unit_id
           JOIN products p ON p.id = vu.product_id
           LEFT JOIN order_items oi ON oi.id = w.order_item_id
           LEFT JOIN orders o ON o.id = oi.order_id
           WHERE w.customer_id = $1 OR o.customer_id = $1
           ORDER BY w.id DESC`,
          [cust.id],
        )
      ).rows;

      const requests = (
        await client.query<{
          id: string;
          code: string;
          vehicle_unit_id: string;
          frame_number: string;
          status: string;
          eligibility_status: string | null;
          description: string;
          received_at: Date | null;
        }>(
          `SELECT wr.id::text AS id,
                  wr.code,
                  wr.vehicle_unit_id::text AS vehicle_unit_id,
                  vu.frame_number,
                  wr.status,
                  wr.eligibility_status,
                  wr.description,
                  wr.received_at
           FROM warranty_requests wr
           JOIN vehicle_units vu ON vu.id = wr.vehicle_unit_id
           WHERE wr.customer_id = $1
           ORDER BY wr.id DESC
           LIMIT 30`,
          [cust.id],
        )
      ).rows;

      return {
        warranties: warranties.map((w) => ({
          id: w.id,
          vehicleUnitId: w.vehicle_unit_id,
          frameNumber: w.frame_number,
          sku: w.sku,
          productName: w.product_name,
          policyVersion: w.policy_version,
          startDate: w.start_date,
          endDate: w.end_date,
          batteryWarrantyEnd: w.battery_warranty_end,
          motorWarrantyEnd: w.motor_warranty_end,
          status: w.status,
          orderCode: w.order_code,
        })),
        requests: requests.map((r) => ({
          id: r.id,
          code: r.code,
          vehicleUnitId: r.vehicle_unit_id,
          frameNumber: r.frame_number,
          status: r.status,
          eligibilityStatus: r.eligibility_status,
          description: r.description,
          receivedAt: r.received_at,
        })),
      };
    });
  }

  private async buildPublicWarrantyView(
    unit: UnitOwnerRow,
    cookie: string | undefined,
    isStaff: boolean,
  ) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const wRow = (
        await client.query<{
          id: string;
          policy_version: string;
          start_date: string;
          end_date: string;
          battery_warranty_end: string | null;
          motor_warranty_end: string | null;
          status: string;
          vehicle_months: number;
          battery_months: number | null;
          motor_months: number | null;
          terms: string;
          maintenance_schedule: string | null;
          today: string;
        }>(
          `SELECT w.id::text AS id,
                  w.policy_version,
                  w.start_date::text AS start_date,
                  w.end_date::text AS end_date,
                  w.battery_warranty_end::text AS battery_warranty_end,
                  w.motor_warranty_end::text AS motor_warranty_end,
                  w.status,
                  wp.vehicle_months,
                  wp.battery_months,
                  wp.motor_months,
                  wp.terms,
                  wp.maintenance_schedule,
                  (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS today
           FROM warranties w
           JOIN warranty_policies wp ON wp.version_code = w.policy_version
           WHERE w.vehicle_unit_id = $1
           ORDER BY w.id DESC
           LIMIT 1`,
          [unit.vehicle_unit_id],
        )
      ).rows[0];

      const requests = (
        await client.query<{
          id: string;
          code: string;
          status: string;
          eligibility_status: string | null;
          description: string;
          received_at: Date | null;
        }>(
          `SELECT id::text AS id,
                  code,
                  status,
                  eligibility_status,
                  description,
                  received_at
           FROM warranty_requests
           WHERE vehicle_unit_id = $1
           ORDER BY id DESC
           LIMIT 20`,
          [unit.vehicle_unit_id],
        )
      ).rows;

      const repairs = (
        await client.query<{
          id: string;
          code: string;
          warranty_request_id: string | null;
          is_warranty: boolean;
          status: string;
          received_at: Date | null;
          delivered_at: Date | null;
        }>(
          `SELECT id::text AS id,
                  code,
                  warranty_request_id::text AS warranty_request_id,
                  is_warranty,
                  status,
                  received_at,
                  delivered_at
           FROM repair_tickets
           WHERE vehicle_unit_id = $1
           ORDER BY id DESC
           LIMIT 20`,
          [unit.vehicle_unit_id],
        )
      ).rows;

      const progressByTicket = new Map<
        string,
        Array<{ status: string; note: string | null; occurredAt: Date }>
      >();
      if (repairs.length > 0) {
        const progRows = (
          await client.query<{
            repair_ticket_id: string;
            status: string;
            note: string | null;
            occurred_at: Date;
          }>(
            `SELECT repair_ticket_id::text AS repair_ticket_id,
                    status,
                    note,
                    occurred_at
             FROM repair_progress
             WHERE repair_ticket_id = ANY($1::bigint[])
             ORDER BY id ASC`,
            [repairs.map((r) => r.id)],
          )
        ).rows;
        for (const row of progRows) {
          const list = progressByTicket.get(row.repair_ticket_id) ?? [];
          list.push({ status: row.status, note: row.note, occurredAt: row.occurred_at });
          progressByTicket.set(row.repair_ticket_id, list);
        }
      }

      // Public response strictly omits customer PII (phone/email/address) and cost data.
      return {
        vehicle: {
          vehicleUnitId: unit.vehicle_unit_id,
          frameNumber: unit.frame_number,
          sku: unit.sku,
          productName: unit.product_name,
          unitStatus: unit.unit_status,
          orderCode: unit.order_code,
        },
        warranty: wRow
          ? {
              id: wRow.id,
              policyVersion: wRow.policy_version,
              status: wRow.status,
              startDate: wRow.start_date,
              endDate: wRow.end_date,
              batteryWarrantyEnd: wRow.battery_warranty_end,
              motorWarrantyEnd: wRow.motor_warranty_end,
              vehicleActive: wRow.status === 'ACTIVE' && wRow.today <= wRow.end_date,
              batteryActive:
                wRow.status === 'ACTIVE' &&
                wRow.battery_warranty_end !== null &&
                wRow.today <= wRow.battery_warranty_end,
              motorActive:
                wRow.status === 'ACTIVE' &&
                wRow.motor_warranty_end !== null &&
                wRow.today <= wRow.motor_warranty_end,
            }
          : null,
        policySnapshot: wRow
          ? {
              versionCode: wRow.policy_version,
              vehicleMonths: wRow.vehicle_months,
              batteryMonths: wRow.battery_months,
              motorMonths: wRow.motor_months,
              terms: wRow.terms,
              maintenanceSchedule: wRow.maintenance_schedule,
            }
          : null,
        warrantyActionToken: isStaff ? null : this.actionToken(unit.vehicle_unit_id, cookie),
        warrantyRequests: requests.map((r) => ({
          id: r.id,
          code: r.code,
          status: r.status,
          eligibilityStatus: r.eligibility_status,
          description: r.description,
          receivedAt: r.received_at,
        })),
        repairTickets: repairs.map((t) => ({
          id: t.id,
          code: t.code,
          warrantyRequestId: t.warranty_request_id,
          isWarranty: t.is_warranty,
          status: t.status,
          receivedAt: t.received_at,
          deliveredAt: t.delivered_at,
          progress: progressByTicket.get(t.id) ?? [],
        })),
      };
    });
  }

  async lookupPublicByFrame(
    frameNumber: string,
    cookie: string | undefined,
  ) {
    const unit = await this.resolveUnitOwnershipContext({ frameNumber: frameNumber.trim() });
    const access = await this.authorizeVehicleCaller(unit, cookie, undefined, undefined, false);
    return this.buildPublicWarrantyView(unit!, cookie, access.isStaff);
  }

  async lookupPublicById(id: string, cookie: string | undefined) {
    const warrantyId = parsePositiveBigint(id, 'ID bảo hành');
    const row = (
      await this.db.query<{ vehicle_unit_id: string }>(
        'SELECT vehicle_unit_id::text AS vehicle_unit_id FROM warranties WHERE id = $1',
        [warrantyId],
      )
    ).rows[0];
    if (!row) {
      throw new ForbiddenException('Không thể truy cập hồ sơ bảo hành.');
    }
    const unit = await this.resolveUnitOwnershipContext({ vehicleUnitId: row.vehicle_unit_id });
    const access = await this.authorizeVehicleCaller(unit, cookie, undefined, undefined, false);
    return this.buildPublicWarrantyView(unit!, cookie, access.isStaff);
  }

  private async insertWarrantyRequestOnClient(
    client: PoolClient,
    params: {
      unit: UnitOwnerRow;
      description: string;
      evidenceUrl: string | null;
      actorUserId: string | null;
      operationKey: string | null;
      fingerprint: string | null;
    },
  ) {
    const { unit } = params;
    await client.query('SELECT id FROM vehicle_units WHERE id = $1 FOR UPDATE', [
      unit.vehicle_unit_id,
    ]);

    if (
      !unit.order_id ||
      !['DELIVERED', 'COMPLETED', 'RETURNED'].includes(unit.order_status ?? '')
    ) {
      throw new ConflictException('Xe chưa được bàn giao cho khách hàng; không thể gửi bảo hành.');
    }

    const activeReturn = await client.query(
      `SELECT 1 FROM return_requests
       WHERE vehicle_unit_id = $1 AND status IN ('REQUESTED', 'RECEIVED_PENDING_APPROVAL', 'APPROVED')
       LIMIT 1`,
      [unit.vehicle_unit_id],
    );
    if (activeReturn.rowCount) {
      throw new ConflictException('Xe đang có yêu cầu đổi trả chưa kết thúc.');
    }

    const duplicate = await client.query(
      `SELECT 1 FROM warranty_requests
       WHERE vehicle_unit_id = $1 AND status IN ('SUBMITTED', 'RECEIVED', 'ASSESSED')
       LIMIT 1`,
      [unit.vehicle_unit_id],
    );
    if (duplicate.rowCount) {
      throw new ConflictException('Xe đang có yêu cầu bảo hành đang được xử lý.');
    }

    const warranty = (
      await client.query<{ id: string }>(
        `SELECT id::text AS id
         FROM warranties
         WHERE vehicle_unit_id = $1
         ORDER BY id DESC
         LIMIT 1`,
        [unit.vehicle_unit_id],
      )
    ).rows[0];

    let wrId: string;
    let code: string;
    do {
      wrId = (
        await client.query<{ id: string }>(
          "SELECT nextval(pg_get_serial_sequence('warranty_requests','id'))::text AS id",
        )
      ).rows[0].id;
      code = `WR${wrId}`;
    } while ((await client.query('SELECT 1 FROM warranty_requests WHERE code = $1', [code])).rowCount);

    await client.query(
      `INSERT INTO warranty_requests(
         id, code, warranty_id, vehicle_unit_id, customer_id,
         status, description, evidence_url
       ) VALUES ($1, $2, $3, $4, $5, 'SUBMITTED', $6, $7)`,
      [
        wrId,
        code,
        warranty?.id ?? null,
        unit.vehicle_unit_id,
        unit.customer_id,
        params.description,
        params.evidenceUrl,
      ],
    );

    const result = {
      id: wrId,
      code,
      warrantyId: warranty?.id ?? null,
      vehicleUnitId: unit.vehicle_unit_id,
      frameNumber: unit.frame_number,
      status: 'SUBMITTED',
    };

    await client.query(
      `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
       VALUES ($1, 'WARRANTY_REQUEST_SUBMITTED', 'warranty_requests', $2, $3::jsonb)`,
      [
        params.actorUserId,
        wrId,
        JSON.stringify({
          operationKey: params.operationKey,
          fingerprint: params.fingerprint,
          createdByUserId: params.actorUserId,
          result,
        }),
      ],
    );

    return result;
  }

  private cleanEvidenceUrl(evidenceUrl: string | undefined): string | null {
    if (!evidenceUrl) return null;
    const trimmed = evidenceUrl.trim();
    if (!trimmed) return null;
    if (/[\x00-\x1f\x7f]/.test(trimmed)) {
      throw new BadRequestException('Đường dẫn bằng chứng không hợp lệ.');
    }
    return trimmed;
  }

  async createPublicWarrantyRequest(
    input: CreateWarrantyRequestDto,
    cookie: string | undefined,
    csrf: string | undefined,
    warrantyToken: string | undefined,
    idempotencyKeyHeader?: string,
  ) {
    if (input.verified === false) {
      throw new ForbiddenException('Chưa xác minh quyền sở hữu xe để gửi bảo hành.');
    }
    if (!input.vehicleUnitId && !input.frameNumber) {
      throw new BadRequestException('Cần chọn xe hoặc nhập số khung.');
    }
    const unit = await this.resolveUnitOwnershipContext({
      vehicleUnitId: input.vehicleUnitId,
      frameNumber: input.frameNumber,
    });
    const caller = await this.authorizeVehicleCaller(
      unit,
      cookie,
      csrf,
      warrantyToken,
      true,
    );

    const operationKey = idempotencyKeyHeader
      ? parseUuidKey(idempotencyKeyHeader, 'UC17_WARRANTY')
      : null;
    const fingerprint = operationKey
      ? createHash('sha256')
          .update(
            JSON.stringify({
              actor: caller.actorUserId,
              vehicleUnitId: unit!.vehicle_unit_id,
              description: input.description.trim(),
            }),
          )
          .digest('hex')
      : null;

    return this.tx.run(async (client) => {
      if (operationKey) {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
          operationKey,
        ]);
        const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
          `SELECT after_json FROM audit_logs
           WHERE action = 'WARRANTY_REQUEST_SUBMITTED' AND entity = 'warranty_requests'
             AND after_json->>'operationKey' = $1
           ORDER BY id DESC LIMIT 1`,
          [operationKey],
        );
        if (prior.rows[0]) {
          if (prior.rows[0].after_json.fingerprint !== fingerprint) {
            throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
          }
          return prior.rows[0].after_json.result;
        }
      }

      if (caller.isStaff && caller.actorUserId) {
        await this.policy.resolveActiveEmployee(client, caller.actorUserId, true);
      }

      return this.insertWarrantyRequestOnClient(client, {
        unit: unit!,
        description: input.description.trim(),
        evidenceUrl: this.cleanEvidenceUrl(input.evidenceUrl),
        actorUserId: caller.actorUserId,
        operationKey,
        fingerprint,
      });
    });
  }

  async createStaffWarrantyRequest(
    token: string | null,
    actor: string,
    input: StaffCreateWarrantyRequestDto,
    idempotencyKey: string,
  ) {
    if (!input.vehicleUnitId && !input.frameNumber) {
      throw new BadRequestException('Cần chọn xe hoặc nhập số khung.');
    }
    const unit = await this.resolveUnitOwnershipContext({
      vehicleUnitId: input.vehicleUnitId,
      frameNumber: input.frameNumber,
    });
    if (!unit) {
      throw new NotFoundException('Không tìm thấy số khung xe.');
    }
    const operationKey = parseUuidKey(idempotencyKey, 'UC33_CREATE');
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          vehicleUnitId: unit.vehicle_unit_id,
          description: input.description.trim(),
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC33']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'WARRANTY_REQUEST_SUBMITTED' AND entity = 'warranty_requests'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      return this.insertWarrantyRequestOnClient(client, {
        unit,
        description: input.description.trim(),
        evidenceUrl: this.cleanEvidenceUrl(input.evidenceUrl),
        actorUserId: actor,
        operationKey,
        fingerprint,
      });
    });
  }

  async getPublicWarrantyRequestDetail(id: string, cookie: string | undefined) {
    const requestId = parsePositiveBigint(id, 'ID yêu cầu bảo hành');
    const row = (
      await this.db.query<{
        id: string;
        code: string;
        warranty_id: string | null;
        vehicle_unit_id: string;
        status: string;
        eligibility_status: string | null;
        description: string;
        received_at: Date | null;
      }>(
        `SELECT id::text AS id, code, warranty_id::text AS warranty_id,
                vehicle_unit_id::text AS vehicle_unit_id, status,
                eligibility_status, description, received_at
         FROM warranty_requests
         WHERE id = $1`,
        [requestId],
      )
    ).rows[0];
    if (!row) {
      throw new ForbiddenException('Không thể truy cập yêu cầu bảo hành.');
    }
    const unit = await this.resolveUnitOwnershipContext({ vehicleUnitId: row.vehicle_unit_id });
    await this.authorizeVehicleCaller(unit, cookie, undefined, undefined, false);
    return {
      id: row.id,
      code: row.code,
      warrantyId: row.warranty_id,
      vehicleUnitId: row.vehicle_unit_id,
      frameNumber: unit!.frame_number,
      productName: unit!.product_name,
      status: row.status,
      eligibilityStatus: row.eligibility_status,
      description: row.description,
      receivedAt: row.received_at,
    };
  }

  async listStaffWarrantyRequests(
    token: string | null,
    actor: string,
    page: number,
    status: string,
    search: string,
  ) {
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { permissions } = await this.authorizeStaffOnClient(
        client,
        token,
        actor,
        STAFF_WARRANTY_PERMISSIONS,
      );

      const res = await client.query<{ total: number; requests: unknown[] }>(
        `WITH filtered AS (
           SELECT wr.id,
                  wr.code,
                  wr.warranty_id,
                  wr.vehicle_unit_id,
                  vu.frame_number,
                  p.sku,
                  p.name AS product_name,
                  wr.status,
                  wr.eligibility_status,
                  wr.description,
                  wr.received_at,
                  w.policy_version,
                  w.end_date,
                  a.id AS approval_id,
                  a.status AS approval_status
           FROM warranty_requests wr
           JOIN vehicle_units vu ON vu.id = wr.vehicle_unit_id
           JOIN products p ON p.id = vu.product_id
           LEFT JOIN warranties w ON w.id = wr.warranty_id
           LEFT JOIN approval_requests a ON a.id = wr.approval_id
           WHERE ($1::text = '' OR wr.status = $1)
             AND ($2::text = '' OR strpos(lower(wr.code), lower($2)) > 0
                  OR strpos(lower(vu.frame_number), lower($2)) > 0
                  OR strpos(lower(p.sku), lower($2)) > 0)
         )
         SELECT (SELECT count(*)::int FROM filtered) AS total,
                COALESCE(
                  (
                    SELECT json_agg(row ORDER BY row.id::bigint DESC)
                    FROM (
                      SELECT id::text AS id,
                             code,
                             warranty_id::text AS "warrantyId",
                             vehicle_unit_id::text AS "vehicleUnitId",
                             frame_number AS "frameNumber",
                             sku,
                             product_name AS "productName",
                             status,
                             eligibility_status AS "eligibilityStatus",
                             description,
                             received_at AS "receivedAt",
                             policy_version AS "policyVersion",
                             end_date::text AS "endDate",
                             approval_id::text AS "approvalId",
                             approval_status AS "approvalStatus"
                      FROM filtered
                      ORDER BY filtered.id DESC
                      LIMIT 20 OFFSET $3
                    ) row
                  ),
                  '[]'::json
                ) AS requests`,
        [status, search, (page - 1) * 20],
      );

      return {
        page,
        pageSize: 20,
        total: res.rows[0]?.total ?? 0,
        requests: res.rows[0]?.requests ?? [],
        capabilities: {
          canReceive: permissions.includes('UC33'),
          canAssess: permissions.includes('UC34'),
          canRepair: permissions.includes('UC35'),
          canDecideException: permissions.includes('UC57'),
        },
      };
    });
  }

  async staffDetail(token: string | null, actor: string, id: string) {
    const requestId = parsePositiveBigint(id, 'ID yêu cầu bảo hành');
    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const { permissions } = await this.authorizeStaffOnClient(
        client,
        token,
        actor,
        STAFF_WARRANTY_PERMISSIONS,
      );
      const { request, warranty, unit } = await this.policy.lockWarrantyClaimTree(
        client,
        requestId,
        false,
      );

      const vehicleCoverage = await this.policy.evaluateCoverageOnDate(
        client,
        warranty,
        request.received_at,
        'VEHICLE',
      );
      const batteryCoverage = await this.policy.evaluateCoverageOnDate(
        client,
        warranty,
        request.received_at,
        'BATTERY',
      );
      const motorCoverage = await this.policy.evaluateCoverageOnDate(
        client,
        warranty,
        request.received_at,
        'MOTOR',
      );

      const approvals = (
        await client.query<{
          id: string;
          approval_type: string;
          status: string;
          requested_by: string;
          requester_name: string;
          approver_id: string | null;
          approver_name: string | null;
          requested_amount: string | null;
          reason: string | null;
          decided_at: Date | null;
          expires_at: Date | null;
          request_payload: Record<string, unknown> | null;
        }>(
          `SELECT a.id::text AS id,
                  a.approval_type,
                  a.status,
                  a.requested_by::text AS requested_by,
                  u1.username AS requester_name,
                  a.approver_id::text AS approver_id,
                  u2.username AS approver_name,
                  a.requested_amount::text AS requested_amount,
                  a.reason,
                  a.decided_at,
                  a.expires_at,
                  a.request_payload
           FROM approval_requests a
           JOIN users u1 ON u1.id = a.requested_by
           LEFT JOIN users u2 ON u2.id = a.approver_id
           WHERE a.ref_type = 'warranty_requests' AND a.ref_id = $1
           ORDER BY a.id DESC`,
          [requestId],
        )
      ).rows;

      const repairTickets = (
        await client.query<{ id: string; code: string; status: string; is_warranty: boolean }>(
          `SELECT id::text AS id, code, status, is_warranty
           FROM repair_tickets
           WHERE warranty_request_id = $1
           ORDER BY id DESC`,
          [requestId],
        )
      ).rows;

      const audits = (
        await client.query<{
          id: string;
          action: string;
          actor: string | null;
          occurred_at: Date;
          after_json: Record<string, unknown> | null;
        }>(
          `SELECT al.id::text AS id,
                  al.action,
                  u.username AS actor,
                  al.occurred_at,
                  al.after_json
           FROM audit_logs al
           LEFT JOIN users u ON u.id = al.user_id
           WHERE al.entity = 'warranty_requests' AND al.entity_id = $1
           ORDER BY al.id DESC`,
          [requestId],
        )
      ).rows;

      return {
        id: request.id,
        code: request.code,
        status: request.status,
        eligibilityStatus: request.eligibility_status,
        eligibilityReason: request.eligibility_reason,
        examinedBy: request.examined_by,
        approvalId: request.approval_id,
        description: request.description,
        evidenceUrl: request.evidence_url,
        receivedAt: request.received_at,
        vehicle: unit,
        warranty: warranty
          ? {
              id: warranty.id,
              policyVersion: warranty.policy_version,
              status: warranty.status,
              startDate: warranty.start_date,
              endDate: warranty.end_date,
              batteryWarrantyEnd: warranty.battery_warranty_end,
              motorWarrantyEnd: warranty.motor_warranty_end,
              terms: warranty.terms,
              maintenanceSchedule: warranty.maintenance_schedule,
            }
          : null,
        coverageEvaluation: {
          vehicle: vehicleCoverage,
          battery: batteryCoverage,
          motor: motorCoverage,
        },
        approvals: approvals.map((a) => ({
          id: a.id,
          approvalType: a.approval_type,
          status: a.status,
          requestedBy: a.requested_by,
          requesterName: a.requester_name,
          approverId: a.approver_id,
          approverName: a.approver_name,
          requestedAmount: a.requested_amount,
          reason: a.reason,
          decidedAt: a.decided_at,
          expiresAt: a.expires_at,
          payload: a.request_payload,
        })),
        repairTickets: repairTickets.map((t) => ({
          id: t.id,
          code: t.code,
          status: t.status,
          isWarranty: t.is_warranty,
        })),
        audits: audits.map((a) => ({
          id: a.id,
          action: a.action,
          actor: a.actor,
          occurredAt: a.occurred_at,
          detail: a.after_json?.result ?? null,
        })),
        capabilities: {
          canReceive: permissions.includes('UC33'),
          canAssess: permissions.includes('UC34'),
          canRepair: permissions.includes('UC35'),
          canDecideException: permissions.includes('UC57'),
        },
      };
    });
  }

  async receiveWarrantyRequest(
    token: string | null,
    actor: string,
    id: string,
    input: ReceiveWarrantyDto,
    idempotencyKey: string,
  ) {
    const requestId = parsePositiveBigint(id, 'ID yêu cầu bảo hành');
    const operationKey = parseUuidKey(idempotencyKey, 'UC33_RECEIVE');
    const condition = input.condition.trim();
    const accessoriesNote = input.accessoriesNote?.trim() || null;
    const evidenceUrl = this.cleanEvidenceUrl(input.evidenceUrl);

    if (!input.verified) {
      throw new ForbiddenException('Chưa xác minh người mang xe và số khung.');
    }

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          requestId,
          verified: input.verified,
          frameNumber: input.frameNumber?.trim() ?? null,
          condition,
          accessoriesNote,
          evidenceUrl,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      const { employeeId } = await this.authorizeStaffOnClient(client, token, actor, ['UC33']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'WARRANTY_RECEIVED' AND entity = 'warranty_requests'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const { request, unit } = await this.policy.lockWarrantyClaimTree(
        client,
        requestId,
        true,
      );
      if (request.status !== 'SUBMITTED') {
        throw new ConflictException(
          `Trạng thái ${request.status} không cho phép tiếp nhận lại (cần SUBMITTED).`,
        );
      }
      if (
        input.frameNumber &&
        input.frameNumber.trim().toUpperCase() !== unit.frame_number.trim().toUpperCase()
      ) {
        throw new ConflictException('Số khung xe tiếp nhận thực tế không khớp yêu cầu bảo hành.');
      }

      await client.query(
        `UPDATE warranty_requests
         SET status = 'RECEIVED',
             received_at = now(),
             examined_by = $2,
             evidence_url = COALESCE($3, evidence_url)
         WHERE id = $1`,
        [requestId, employeeId, evidenceUrl],
      );

      const result = {
        warrantyRequestId: requestId,
        code: request.code,
        status: 'RECEIVED',
        frameNumber: unit.frame_number,
        condition,
        accessoriesNote,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'WARRANTY_RECEIVED', 'warranty_requests', $2, $3::jsonb)`,
        [actor, requestId, JSON.stringify({ operationKey, fingerprint, result })],
      );

      return result;
    });
  }

  async assessWarrantyRequest(
    token: string | null,
    actor: string,
    id: string,
    input: AssessWarrantyDto,
    idempotencyKey: string,
  ) {
    const requestId = parsePositiveBigint(id, 'ID yêu cầu bảo hành');
    const operationKey = parseUuidKey(idempotencyKey, 'UC34_ASSESS');
    const evidence = input.evidence.trim();
    const reason = input.reason.trim();
    const evidenceUrl = this.cleanEvidenceUrl(input.evidenceUrl);

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          requestId,
          eligible: input.eligible,
          componentScope: input.componentScope,
          evidence,
          reason,
          evidenceUrl,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      const { employeeId } = await this.authorizeStaffOnClient(client, token, actor, ['UC34']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'WARRANTY_ASSESSED' AND entity = 'warranty_requests'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const { request, warranty } = await this.policy.lockWarrantyClaimTree(
        client,
        requestId,
        true,
      );
      if (!['RECEIVED', 'ASSESSED'].includes(request.status)) {
        throw new ConflictException(
          `Trạng thái ${request.status} không hợp lệ để đánh giá kỹ thuật (cần RECEIVED).`,
        );
      }

      const activeApprovals = await client.query(
        `SELECT 1 FROM approval_requests
         WHERE approval_type = 'WARRANTY_EXCEPTION'
           AND ref_type = 'warranty_requests'
           AND ref_id = $1
           AND status IN ('SUBMITTED', 'APPROVED', 'REJECTED')
         LIMIT 1`,
        [requestId],
      );
      if (activeApprovals.rowCount) {
        throw new ConflictException(
          'Hồ sơ đã trình/duyệt ngoại lệ UC57; không thể chỉnh sửa kết luận kỹ thuật.',
        );
      }

      const coverage = await this.policy.evaluateCoverageOnDate(
        client,
        warranty,
        request.received_at,
        input.componentScope,
      );

      if (input.eligible && !coverage.withinTerm) {
        throw new ConflictException(
          'Xe/hạng mục ngoài phạm vi hoặc hết hạn chính sách bảo hành snapshot; phải đánh dấu INELIGIBLE để chuyển báo giá hoặc trình ngoại lệ UC57.',
        );
      }

      const eligibilityStatus = input.eligible ? 'ELIGIBLE' : 'INELIGIBLE';
      const combinedReason = `${reason} [Hạng mục: ${input.componentScope}; Bằng chứng: ${evidence}]`;

      await client.query(
        `UPDATE warranty_requests
         SET status = 'ASSESSED',
             eligibility_status = $2,
             eligibility_reason = $3,
             examined_by = $4,
             evidence_url = COALESCE($5, evidence_url)
         WHERE id = $1`,
        [requestId, eligibilityStatus, combinedReason, employeeId, evidenceUrl],
      );

      const result = {
        warrantyRequestId: requestId,
        code: request.code,
        status: 'ASSESSED',
        eligibilityStatus,
        eligibilityReason: combinedReason,
        componentScope: input.componentScope,
        policyCoverage: coverage,
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'WARRANTY_ASSESSED', 'warranty_requests', $2, $3::jsonb)`,
        [actor, requestId, JSON.stringify({ operationKey, fingerprint, evidence, result })],
      );

      return result;
    });
  }

  async escalateException(
    token: string | null,
    actor: string,
    id: string,
    input: EscalateWarrantyExceptionDto,
    idempotencyKey: string,
  ) {
    const requestId = parsePositiveBigint(id, 'ID yêu cầu bảo hành');
    const operationKey = parseUuidKey(idempotencyKey, 'UC34_WARRANTY_EXCEPTION');
    const reason = input.reason.trim();
    const estimatedCost = input.estimatedCost ?? '0.00';
    const costResponsibility = input.costResponsibility ?? 'STORE_ABSORBED';
    const evidenceUrl = this.cleanEvidenceUrl(input.evidenceUrl);

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          actor,
          requestId,
          reason,
          estimatedCost,
          costResponsibility,
          evidenceUrl,
        }),
      )
      .digest('hex');

    return this.tx.run(async (client) => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [operationKey]);
      await this.authorizeStaffOnClient(client, token, actor, ['UC33', 'UC34']);

      const prior = await client.query<{ after_json: { fingerprint: string; result: unknown } }>(
        `SELECT after_json FROM audit_logs
         WHERE action = 'WARRANTY_EXCEPTION_REQUESTED' AND entity = 'warranty_requests'
           AND after_json->>'operationKey' = $1
         ORDER BY id DESC LIMIT 1`,
        [operationKey],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        }
        return prior.rows[0].after_json.result;
      }

      const { request, unit, warranty } = await this.policy.lockWarrantyClaimTree(
        client,
        requestId,
        true,
      );
      if (request.status !== 'ASSESSED' || !request.eligibility_reason?.trim()) {
        throw new ConflictException(
          'Cần hoàn tất đánh giá kỹ thuật và ghi rõ kết luận/bằng chứng (UC34) trước khi trình ngoại lệ UC57.',
        );
      }

      const existing = await client.query(
        `SELECT 1 FROM approval_requests
         WHERE approval_type = 'WARRANTY_EXCEPTION'
           AND ref_type = 'warranty_requests'
           AND ref_id = $1
           AND status IN ('SUBMITTED', 'APPROVED')
         LIMIT 1
         FOR UPDATE`,
        [requestId],
      );
      if (existing.rowCount) {
        throw new ConflictException('Yêu cầu bảo hành này đã được trình hoặc duyệt ngoại lệ.');
      }

      const approval = await client.query<{ id: string }>(
        `INSERT INTO approval_requests(
           approval_type, ref_type, ref_id, requested_by, requested_amount,
           status, requested_version, request_payload, expires_at
         ) VALUES (
           'WARRANTY_EXCEPTION', 'warranty_requests', $1, $2, $3,
           'SUBMITTED', 1, $4::jsonb, now() + interval '14 days'
         )
         RETURNING id::text AS id`,
        [
          requestId,
          actor,
          estimatedCost,
          JSON.stringify({
            warrantyRequestCode: request.code,
            vehicleUnitId: unit.id,
            frameNumber: unit.frame_number,
            policyVersion: warranty?.policy_version ?? null,
            eligibilityStatus: request.eligibility_status,
            eligibilityReason: request.eligibility_reason,
            outOfPolicyReason: reason,
            costResponsibility,
            evidenceUrl: evidenceUrl ?? request.evidence_url,
          }),
        ],
      );
      const approvalId = approval.rows[0].id;

      await client.query(
        `UPDATE warranty_requests
         SET approval_id = $2,
             evidence_url = COALESCE($3, evidence_url)
         WHERE id = $1`,
        [requestId, approvalId, evidenceUrl],
      );

      const result = {
        warrantyRequestId: requestId,
        code: request.code,
        approvalId,
        approvalType: 'WARRANTY_EXCEPTION',
        status: 'SUBMITTED',
      };

      await client.query(
        `INSERT INTO audit_logs(user_id, action, entity, entity_id, after_json)
         VALUES ($1, 'WARRANTY_EXCEPTION_REQUESTED', 'warranty_requests', $2, $3::jsonb)`,
        [actor, requestId, JSON.stringify({ operationKey, fingerprint, result })],
      );

      return result;
    });
  }
}
