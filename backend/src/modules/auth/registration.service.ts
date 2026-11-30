import { BadRequestException, Injectable } from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { PasswordHashService } from './password-hash.service';
import { RegisterDto } from './dto/register.dto';
import { VerifyAccountDto } from './dto/verify-account.dto';
import { encryptNotification, otpHash, otpMatches } from './otp-crypto';

const GENERIC_RESULT = { status: 'VERIFICATION_REQUIRED' };
const INVALID_CODE = 'Mã xác minh không hợp lệ hoặc đã hết hiệu lực.';

@Injectable()
export class RegistrationService {
  constructor(private readonly transaction: TransactionService,
    private readonly passwords: PasswordHashService) {}

  private async settings(client: PoolClient): Promise<{ ttl: number; attempts: number;
    resend: number; sends: number }> {
    const result = await client.query<{ setting_key: string; setting_value: string }>(`
      SELECT setting_key,setting_value FROM system_settings
      WHERE setting_key=ANY($1)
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

  private code(): string { return randomInt(0, 1_000_000).toString().padStart(6, '0'); }

  private async queue(client: PoolClient, userId: string, email: string,
    code: string, challengeId: string): Promise<void> {
    const body = encryptNotification(`Mã xác minh EcoBike của bạn: ${code}. Mã chỉ dùng một lần.`);
    await client.query(`
      INSERT INTO notifications(user_id,recipient,channel,title,status,event_key,body)
      VALUES ($1,$2,'EMAIL','Xác minh tài khoản EcoBike','PENDING',$3,$4)
    `, [userId, email, `account-verification:${challengeId}:${randomUUID()}`, body]);
  }

  async register(input: RegisterDto): Promise<typeof GENERIC_RESULT> {
    if (input.password !== input.confirmPassword ||
      !/[A-Z]/.test(input.password) || !/[a-z]/.test(input.password) ||
      !/[0-9]/.test(input.password) || !/[^A-Za-z0-9]/.test(input.password)) {
      throw new BadRequestException('Mật khẩu cần 8–64 ký tự, chữ hoa, chữ thường, số và ký tự đặc biệt; xác nhận phải khớp.');
    }
    const username = input.username.trim();
    const email = input.email.trim().toLowerCase();
    const name = input.fullName.trim();
    if (!name) throw new BadRequestException('Họ tên không được để trống.');
    const passwordHash = await this.passwords.hash(input.password);
    await this.transaction.run(async (client) => {
      for (const key of [`register:email:${email}`, `register:user:${username.toLowerCase()}`].sort()) {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [key]);
      }
      const existing = await client.query(`
        SELECT id FROM users WHERE lower(email)=$1 OR lower(username)=lower($2) LIMIT 1
      `, [email, username]);
      if (existing.rowCount) return;
      const settings = await this.settings(client);
      const role = await client.query<{ id: string }>("SELECT id FROM roles WHERE code='CUSTOMER' AND NOT is_abstract");
      if (role.rowCount !== 1) throw new Error('CUSTOMER role is unavailable');
      const user = await client.query<{ id: string }>(`
        INSERT INTO users(username,email,role_id,status,password_hash)
        VALUES ($1,$2,$3,'PENDING_VERIFICATION',$4) RETURNING id
      `, [username, email, role.rows[0].id, passwordHash]);
      const userId = user.rows[0].id;
      await client.query('INSERT INTO customers(user_id,full_name,email) VALUES ($1,$2,$3)',
        [userId, name, email]);
      const code = this.code();
      const challenge = await client.query<{ id: string }>(`
        INSERT INTO password_resets(user_id,purpose,token_hash,expires_at,recipient,
          subject_type,subject_id,last_sent_at,send_count)
        VALUES ($1,'VERIFY_ACCOUNT','pending',now()+($2::int*interval '1 minute'),$3,
          'USER',$1,now(),1) RETURNING id
      `, [userId, settings.ttl, email]);
      const challengeId = challenge.rows[0].id;
      await client.query('UPDATE password_resets SET token_hash=$2 WHERE id=$1',
        [challengeId, otpHash(challengeId, userId, code)]);
      await this.queue(client, userId, email, code, challengeId);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id)
        VALUES ($1,'ACCOUNT_REGISTERED','users',$1)`, [userId]);
    });
    return GENERIC_RESULT;
  }

  async verify(input: VerifyAccountDto): Promise<{ status: 'VERIFIED' }> {
    const email = input.email.trim().toLowerCase();
    const success = await this.transaction.run(async (client) => {
      const user = await client.query<{ id: string; status: string }>(`
        SELECT id,status FROM users WHERE lower(email)=$1 FOR UPDATE
      `, [email]);
      if (user.rowCount !== 1 || user.rows[0].status !== 'PENDING_VERIFICATION') return false;
      const userId = user.rows[0].id;
      const challenge = await client.query<{ id: string; token_hash: string;
        attempts: number; expires_at: Date }>(`
        SELECT id,token_hash,attempts,expires_at FROM password_resets
        WHERE user_id=$1 AND purpose='VERIFY_ACCOUNT' AND used_at IS NULL
        ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE
      `, [userId]);
      if (!challenge.rows[0]) return false;
      const row = challenge.rows[0];
      const settings = await this.settings(client);
      if (row.expires_at <= new Date() || row.attempts >= settings.attempts) return false;
      if (!otpMatches(row.id, userId, input.code, row.token_hash)) {
        await client.query('UPDATE password_resets SET attempts=attempts+1 WHERE id=$1', [row.id]);
        return false;
      }
      await client.query('UPDATE password_resets SET used_at=now(),verified_at=now() WHERE id=$1', [row.id]);
      await client.query(`UPDATE users SET status='ACTIVE',verified_at=now(),email_verified_at=now()
        WHERE id=$1`, [userId]);
      await client.query(`UPDATE customers SET email_verified_at=now(),verified_contact_at=now()
        WHERE user_id=$1`, [userId]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id)
        VALUES ($1,'ACCOUNT_VERIFIED','users',$1)`, [userId]);
      return true;
    });
    if (!success) throw new BadRequestException(INVALID_CODE);
    return { status: 'VERIFIED' };
  }

  async resend(emailInput: string): Promise<typeof GENERIC_RESULT> {
    const email = emailInput.trim().toLowerCase();
    await this.transaction.run(async (client) => {
      const user = await client.query<{ id: string; status: string }>(`
        SELECT id,status FROM users WHERE lower(email)=$1 FOR UPDATE
      `, [email]);
      if (user.rowCount !== 1 || user.rows[0].status !== 'PENDING_VERIFICATION') return;
      const userId = user.rows[0].id;
      const old = await client.query<{ id: string; last_sent_at: Date; send_count: number }>(`
        SELECT id,last_sent_at,send_count FROM password_resets
        WHERE user_id=$1 AND purpose='VERIFY_ACCOUNT' AND used_at IS NULL
        ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE
      `, [userId]);
      if (!old.rows[0]) return;
      const settings = await this.settings(client);
      if (old.rows[0].send_count >= settings.sends ||
        old.rows[0].last_sent_at.getTime() + settings.resend * 1000 > Date.now()) return;
      const code = this.code();
      const challengeId = old.rows[0].id;
      await client.query(`UPDATE password_resets SET token_hash=$2,attempts=0,
        expires_at=now()+($3::int*interval '1 minute'),last_sent_at=now(),
        send_count=send_count+1 WHERE id=$1`,
      [challengeId, otpHash(challengeId, userId, code), settings.ttl]);
      await client.query(`UPDATE notifications SET status='CANCELLED'
        WHERE user_id=$1 AND event_key LIKE $2 AND status IN ('PENDING','RETRY')`,
      [userId, `account-verification:${challengeId}:%`]);
      await this.queue(client, userId, email, code, challengeId);
    });
    return GENERIC_RESULT;
  }
}
