import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
  UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { CreateStaffCustomerDto, UpdateStaffCustomerDto } from './dto/staff-customer.dto';

interface CustomerRow {
  id: string;
  user_id: string | null;
  full_name: string;
  phone: string | null;
  email: string | null;
  phone_verified_at: Date | null;
  email_verified_at: Date | null;
}

@Injectable()
export class StaffCustomersService {
  constructor(private readonly database: DatabaseService,
    private readonly transaction: TransactionService) {}

  private view(row: CustomerRow) {
    return { id: row.id, kind: row.user_id ? 'ACCOUNT' : 'GUEST',
      fullName: row.full_name, phone: row.phone, email: row.email,
      phoneVerified: Boolean(row.phone_verified_at),
      emailVerified: Boolean(row.email_verified_at) };
  }

  private input(input: CreateStaffCustomerDto | UpdateStaffCustomerDto) {
    const fullName = input.fullName.trim();
    const phone = input.phone?.trim() || null;
    const email = input.email?.trim().toLowerCase() || null;
    const reason = input.reason.trim();
    if (!fullName || reason.length < 10 || (!phone && !email)) {
      throw new BadRequestException('Cần họ tên, một cách liên hệ và căn cứ cập nhật hợp lệ.');
    }
    return { fullName, phone, email, reason };
  }

  private async currentStaff(client: PoolClient, actorId: string, token: string) {
    const user = await client.query(`SELECT id FROM users WHERE id=$1 AND status='ACTIVE'
      FOR UPDATE`, [actorId]);
    if (user.rowCount !== 1) throw new UnauthorizedException('Phiên không hợp lệ.');
    const hash = createHash('sha256').update(token).digest('hex');
    const session = await client.query(`SELECT id FROM auth_sessions WHERE user_id=$1
      AND session_token_hash=$2 AND revoked_at IS NULL AND expires_at>now()
      AND session_scope='FULL'`, [actorId, hash]);
    if (session.rowCount !== 1) throw new UnauthorizedException('Phiên không hợp lệ.');
  }

  async list(page: number, limit: number, q: string | null) {
    const filter = `WHERE $1::text IS NULL OR
      position(lower($1::text) in lower(full_name))>0 OR
      position(lower($1::text) in lower(coalesce(phone,'')))>0 OR
      position(lower($1::text) in lower(coalesce(email,'')))>0`;
    const count = await this.database.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM customers ${filter}`, [q]);
    const rows = await this.database.query<CustomerRow>(`
      SELECT id,user_id,full_name,phone,email,phone_verified_at,email_verified_at
      FROM customers ${filter} ORDER BY id DESC LIMIT $2 OFFSET $3
    `, [q, limit, (page - 1) * limit]);
    const totalItems = Number(count.rows[0].total);
    return { items: rows.rows.map((row) => this.view(row)),
      meta: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) } };
  }

  async detail(id: string) {
    const result = await this.database.query<CustomerRow>(`
      SELECT id,user_id,full_name,phone,email,phone_verified_at,email_verified_at
      FROM customers WHERE id=$1
    `, [id]);
    if (!result.rows[0]) throw new NotFoundException('Không tìm thấy khách hàng.');
    return this.view(result.rows[0]);
  }

  async create(actorId: string, token: string, input: CreateStaffCustomerDto,
    key: string | undefined) {
    if (!key || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
      throw new BadRequestException('Cần Idempotency-Key dạng UUID để tạo hồ sơ.');
    }
    const value = this.input(input);
    const fingerprint = createHash('sha256').update(JSON.stringify(value)).digest('hex');
    return this.transaction.run(async (client) => {
      await this.currentStaff(client, actorId, token);
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [`UC24:${actorId}:${key}`]);
      const previous = await client.query<{ entity_id: string; after_json: {
        fingerprint?: string;
      } }>(`SELECT entity_id,after_json FROM audit_logs
        WHERE user_id=$1 AND action='GUEST_CUSTOMER_CREATED'
        AND after_json->>'idempotencyKey'=$2 ORDER BY id DESC LIMIT 1`, [actorId, key]);
      if (previous.rows[0]) {
        if (previous.rows[0].after_json.fingerprint !== fingerprint) {
          throw new ConflictException('Khóa yêu cầu đã dùng với dữ liệu khác.');
        }
        const existing = await client.query<CustomerRow>(`
          SELECT id,user_id,full_name,phone,email,phone_verified_at,email_verified_at
          FROM customers WHERE id=$1`, [previous.rows[0].entity_id]);
        if (!existing.rows[0]) throw new ConflictException('Hồ sơ của yêu cầu trước không còn tồn tại.');
        return this.view(existing.rows[0]);
      }
      const row = await client.query<CustomerRow>(`
        INSERT INTO customers(full_name,phone,email) VALUES ($1,$2,$3)
        RETURNING id,user_id,full_name,phone,email,phone_verified_at,email_verified_at
      `, [value.fullName, value.phone, value.email]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'GUEST_CUSTOMER_CREATED','customers',$2,$3::json)`, [actorId,
        row.rows[0].id, JSON.stringify({ idempotencyKey: key, fingerprint,
          reason: value.reason, fullName: value.fullName,
          phone: value.phone, email: value.email })]);
      return this.view(row.rows[0]);
    });
  }

  async update(actorId: string, token: string, id: string, input: UpdateStaffCustomerDto) {
    const value = this.input(input);
    return this.transaction.run(async (client) => {
      await this.currentStaff(client, actorId, token);
      const current = await client.query<CustomerRow>(`
        SELECT id,user_id,full_name,phone,email,phone_verified_at,email_verified_at
        FROM customers WHERE id=$1 FOR UPDATE
      `, [id]);
      if (!current.rows[0]) throw new NotFoundException('Không tìm thấy khách hàng.');
      if (current.rows[0].user_id) {
        throw new ForbiddenException('Hồ sơ có tài khoản cần chủ tài khoản xác minh thay đổi liên hệ.');
      }
      const before = current.rows[0];
      const updated = await client.query<CustomerRow>(`
        UPDATE customers SET full_name=$2,phone=$3,email=$4 WHERE id=$1
        RETURNING id,user_id,full_name,phone,email,phone_verified_at,email_verified_at
      `, [id, value.fullName, value.phone, value.email]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json)
        VALUES ($1,'GUEST_CUSTOMER_UPDATED','customers',$2,$3::json,$4::json)`, [actorId,
        id, JSON.stringify({ fullName: before.full_name, phone: before.phone, email: before.email }),
        JSON.stringify({ reason: value.reason, fullName: value.fullName,
          phone: value.phone, email: value.email })]);
      return this.view(updated.rows[0]);
    });
  }
}
