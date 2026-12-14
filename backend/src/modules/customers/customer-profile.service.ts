import { BadRequestException, ConflictException, Injectable, NotFoundException,
  UnauthorizedException, HttpException, HttpStatus } from '@nestjs/common';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { encryptNotification, otpHash, otpMatches } from '../auth/otp-crypto';

interface ProfileRow {
  id: string;
  user_id: string;
  username: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  email_verified_at: Date | null;
}

@Injectable()
export class CustomerProfileService {
  constructor(private readonly database: DatabaseService,
    private readonly transaction: TransactionService) {}

  private publicProfile(row: ProfileRow) {
    return { id: row.id, username: row.username, fullName: row.full_name,
      email: row.email, phone: row.phone,
      emailVerified: Boolean(row.email_verified_at) };
  }

  async get(userId: string) {
    const result = await this.database.query<ProfileRow>(`
      SELECT c.id,c.user_id,u.username,c.full_name,c.email,c.phone,c.email_verified_at
      FROM customers c JOIN users u ON u.id=c.user_id
      WHERE c.user_id=$1 AND u.status='ACTIVE'
    `, [userId]);
    if (!result.rows[0]) throw new NotFoundException('Không tìm thấy hồ sơ khách hàng.');
    return this.publicProfile(result.rows[0]);
  }

  private async currentSession(client: PoolClient, userId: string, token: string): Promise<void> {
    const hash = createHash('sha256').update(token).digest('hex');
    const session = await client.query(`SELECT id FROM auth_sessions WHERE user_id=$1
      AND session_token_hash=$2 AND revoked_at IS NULL AND expires_at>now()
      AND session_scope='FULL'`, [userId, hash]);
    if (session.rowCount !== 1) throw new UnauthorizedException('Phiên không hợp lệ.');
  }

  private async lockProfile(client: PoolClient, userId: string): Promise<ProfileRow> {
    const result = await client.query<ProfileRow>(`
      SELECT c.id,c.user_id,u.username,c.full_name,c.email,c.phone,c.email_verified_at
      FROM users u JOIN customers c ON c.user_id=u.id
      WHERE u.id=$1 AND u.status='ACTIVE' FOR UPDATE OF u,c
    `, [userId]);
    if (!result.rows[0]) throw new NotFoundException('Không tìm thấy hồ sơ khách hàng.');
    return result.rows[0];
  }

  private normalizePhone(phoneInput: string | null | undefined, currentPhone: string | null): string | null {
    if (phoneInput === undefined) {
      return currentPhone;
    }
    if (phoneInput === null) {
      return null;
    }
    const trimmed = phoneInput.trim();
    if (!trimmed) {
      return null;
    }
    const digits = trimmed.replace(/\D/g, '');
    if (!/^[0-9+(). -]{8,25}$/.test(trimmed) || digits.length < 8 || digits.length > 20) {
      throw new BadRequestException('Số điện thoại phải dài 8–25 ký tự và gồm 8–20 chữ số hợp lệ.');
    }
    return trimmed;
  }

  async updateProfile(
    userId: string,
    token: string,
    input: { fullName: string; phone?: string | null },
  ) {
    const name = input.fullName.trim();
    if (!name) {
      throw new BadRequestException('Họ tên không được để trống.');
    }
    return this.transaction.run(async (client) => {
      const profile = await this.lockProfile(client, userId);
      await this.currentSession(client, userId, token);
      const nextPhone = this.normalizePhone(input.phone, profile.phone);
      const phoneChanged = (profile.phone ?? null) !== nextPhone;
      const changed = profile.full_name !== name || phoneChanged;
      if (changed) {
        await client.query(
          `UPDATE customers
           SET full_name = $2,
               phone = $3::varchar(25),
               phone_verified_at = CASE WHEN $4::boolean THEN NULL ELSE phone_verified_at END
           WHERE id = $1`,
          [profile.id, name, nextPhone, phoneChanged],
        );
        await client.query(
          `INSERT INTO audit_logs(user_id, action, entity, entity_id)
           VALUES ($1, 'CUSTOMER_PROFILE_UPDATED', 'customers', $2)`,
          [userId, profile.id],
        );
      }
      return this.publicProfile({ ...profile, full_name: name, phone: nextPhone });
    });
  }

  async updateName(userId: string, token: string, fullName: string) {
    return this.updateProfile(userId, token, { fullName });
  }

  private async settings(client: PoolClient): Promise<{ ttl: number; attempts: number;
    resend: number; sends: number }> {
    const result = await client.query<{ setting_key: string; setting_value: string }>(`
      SELECT setting_key,setting_value FROM system_settings WHERE setting_key=ANY($1)
    `, [['OTP_TTL_MINUTES', 'OTP_MAX_ATTEMPTS', 'OTP_RESEND_SECONDS', 'OTP_MAX_SENDS']]);
    const values = Object.fromEntries(result.rows.map((row) =>
      [row.setting_key, Number(row.setting_value)]));
    if (['OTP_TTL_MINUTES', 'OTP_MAX_ATTEMPTS', 'OTP_RESEND_SECONDS', 'OTP_MAX_SENDS']
      .some((key) => !Number.isSafeInteger(values[key]) || values[key] <= 0)) {
      throw new Error('Invalid OTP settings');
    }
    return { ttl: values.OTP_TTL_MINUTES, attempts: values.OTP_MAX_ATTEMPTS,
      resend: values.OTP_RESEND_SECONDS, sends: values.OTP_MAX_SENDS };
  }

  async requestEmailChange(userId: string, token: string, newEmailInput: string) {
    const newEmail = newEmailInput.trim().toLowerCase();
    return this.transaction.run(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [`register:email:${newEmail}`]);
      const profile = await this.lockProfile(client, userId);
      await this.currentSession(client, userId, token);
      if (profile.email?.toLowerCase() === newEmail) {
        throw new BadRequestException('Email mới phải khác email hiện tại.');
      }
      const duplicate = await client.query(`SELECT id FROM users WHERE lower(email)=$1
        AND id<>$2 LIMIT 1`, [newEmail, userId]);
      if (duplicate.rowCount) throw new ConflictException('Email không thể sử dụng.');
      const settings = await this.settings(client);
      const previous = await client.query<{ id: string; recipient: string;
        expires_at: Date; last_sent_at: Date; send_count: number }>(`
        SELECT id,recipient,expires_at,last_sent_at,send_count FROM password_resets
        WHERE user_id=$1 AND subject_type='CUSTOMER' AND subject_id=$2
          AND purpose='VERIFY_CONTACT' AND used_at IS NULL
        ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE
      `, [userId, profile.id]);
      let challengeId: string;
      let sendCount = 1;
      if (previous.rows[0] && previous.rows[0].recipient === newEmail &&
        previous.rows[0].expires_at > new Date()) {
        const row = previous.rows[0];
        if (row.send_count >= settings.sends ||
          row.last_sent_at.getTime() + settings.resend * 1000 > Date.now()) {
          throw new HttpException('Vui lòng đợi trước khi gửi lại mã.', HttpStatus.TOO_MANY_REQUESTS);
        }
        challengeId = row.id;
        sendCount = row.send_count + 1;
      } else {
        if (previous.rows[0]) await client.query(
          'UPDATE password_resets SET used_at=now() WHERE id=$1', [previous.rows[0].id]);
        const inserted = await client.query<{ id: string }>(`
          INSERT INTO password_resets(user_id,purpose,token_hash,expires_at,recipient,
            subject_type,subject_id,last_sent_at,send_count)
          VALUES ($1,'VERIFY_CONTACT','pending',now()+($2::int*interval '1 minute'),$3,
            'CUSTOMER',$4,now(),1) RETURNING id
        `, [userId, settings.ttl, newEmail, profile.id]);
        challengeId = inserted.rows[0].id;
      }
      await client.query(`UPDATE notifications SET status='CANCELLED'
        WHERE user_id=$1 AND event_key LIKE 'contact-verification:%'
          AND status IN ('PENDING','RETRY')`, [userId]);
      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      await client.query(`UPDATE password_resets SET token_hash=$2,attempts=0,
        expires_at=now()+($3::int*interval '1 minute'),last_sent_at=now(),
        send_count=$4 WHERE id=$1`,
      [challengeId, otpHash(challengeId, userId, code, 'VERIFY_CONTACT'),
        settings.ttl, sendCount]);
      await client.query(`INSERT INTO notifications(user_id,recipient,channel,title,status,event_key,body)
        VALUES ($1,$2,'EMAIL','Xác minh email EcoBike','PENDING',$3,$4)`,
      [userId, newEmail, `contact-verification:${challengeId}:${randomUUID()}`,
        encryptNotification(`Mã xác minh email EcoBike của bạn: ${code}. Mã chỉ dùng một lần.`)]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id)
        VALUES ($1,'CUSTOMER_EMAIL_CHANGE_REQUESTED','customers',$2)`, [userId, profile.id]);
      return { status: 'VERIFICATION_REQUIRED', newEmail };
    });
  }

  async verifyEmailChange(userId: string, token: string, code: string) {
    let result;
    try {
      result = await this.transaction.run(async (client) => {
      const profile = await this.lockProfile(client, userId);
      await this.currentSession(client, userId, token);
      const challenge = await client.query<{ id: string; recipient: string;
        token_hash: string; expires_at: Date; attempts: number }>(`
        SELECT id,recipient,token_hash,expires_at,attempts FROM password_resets
        WHERE user_id=$1 AND subject_type='CUSTOMER' AND subject_id=$2
          AND purpose='VERIFY_CONTACT' AND used_at IS NULL
        ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE
      `, [userId, profile.id]);
      const row = challenge.rows[0];
      if (!row) return null;
      const settings = await this.settings(client);
      if (row.expires_at <= new Date() || row.attempts >= settings.attempts) return null;
      if (!otpMatches(row.id, userId, code, row.token_hash, 'VERIFY_CONTACT')) {
        await client.query('UPDATE password_resets SET attempts=attempts+1 WHERE id=$1', [row.id]);
        return null;
      }
      const duplicate = await client.query(`SELECT id FROM users WHERE lower(email)=$1
        AND id<>$2 LIMIT 1`, [row.recipient, userId]);
      if (duplicate.rowCount) throw new ConflictException('Email không thể sử dụng.');
      await client.query('UPDATE users SET email=$2,email_verified_at=now() WHERE id=$1',
        [userId, row.recipient]);
      await client.query(`UPDATE customers SET email=$2,email_verified_at=now(),
        verified_contact_at=now() WHERE id=$1`, [profile.id, row.recipient]);
      await client.query('UPDATE password_resets SET used_at=now() WHERE user_id=$1 AND used_at IS NULL',
        [userId]);
      await client.query(`UPDATE notifications SET status='CANCELLED'
        WHERE user_id=$1 AND status IN ('PENDING','RETRY')
          AND (event_key LIKE 'password-reset:%' OR event_key LIKE 'contact-verification:%')`,
      [userId]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id)
        VALUES ($1,'CUSTOMER_EMAIL_CHANGED','customers',$2)`, [userId, profile.id]);
      return this.publicProfile({ ...profile, email: row.recipient,
        email_verified_at: new Date() });
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('Email không thể sử dụng.');
      }
      throw error;
    }
    if (!result) throw new BadRequestException('Mã xác minh không hợp lệ hoặc đã hết hiệu lực.');
    return result;
  }
}
