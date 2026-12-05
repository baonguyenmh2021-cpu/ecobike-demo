import { BadRequestException, Injectable } from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PasswordHashService } from './password-hash.service';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { encryptNotification, otpHash, otpMatches } from './otp-crypto';

const GENERIC_RESULT = { status: 'IF_ELIGIBLE_EMAIL_SENT' };

@Injectable()
export class PasswordRecoveryService {
  constructor(private readonly transaction: TransactionService,
    private readonly passwords: PasswordHashService,
    private readonly notifications: NotificationsService) {}

  private async settings(client: PoolClient): Promise<{ ttl: number; attempts: number;
    resend: number; sends: number }> {
    const rows = await client.query<{ setting_key: string; setting_value: string }>(`
      SELECT setting_key,setting_value FROM system_settings WHERE setting_key=ANY($1)
    `, [['OTP_TTL_MINUTES', 'OTP_MAX_ATTEMPTS', 'OTP_RESEND_SECONDS', 'OTP_MAX_SENDS']]);
    const values = Object.fromEntries(rows.rows.map((row) =>
      [row.setting_key, Number(row.setting_value)]));
    if (['OTP_TTL_MINUTES', 'OTP_MAX_ATTEMPTS', 'OTP_RESEND_SECONDS', 'OTP_MAX_SENDS']
      .some((key) => !Number.isSafeInteger(values[key]) || values[key] <= 0)) {
      throw new Error('Invalid OTP settings');
    }
    return { ttl: values.OTP_TTL_MINUTES, attempts: values.OTP_MAX_ATTEMPTS,
      resend: values.OTP_RESEND_SECONDS, sends: values.OTP_MAX_SENDS };
  }

  async request(emailInput: string): Promise<typeof GENERIC_RESULT> {
    const email = emailInput.trim().toLowerCase();
    await this.transaction.run(async (client) => {
      const user = await client.query<{ id: string; status: string;
        email_verified_at: Date | null }>(`
        SELECT id,status,email_verified_at FROM users WHERE lower(email)=$1 FOR UPDATE
      `, [email]);
      if (user.rowCount !== 1 || user.rows[0].status !== 'ACTIVE' ||
        !user.rows[0].email_verified_at) return;
      const userId = user.rows[0].id;
      const settings = await this.settings(client);
      const current = await client.query<{ id: string; expires_at: Date;
        last_sent_at: Date; send_count: number }>(`
        SELECT id,expires_at,last_sent_at,send_count FROM password_resets
        WHERE user_id=$1 AND purpose='RESET_PASSWORD' AND used_at IS NULL
        ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE
      `, [userId]);
      let challengeId: string;
      let sendCount = 1;
      if (current.rows[0] && current.rows[0].expires_at > new Date()) {
        const row = current.rows[0];
        if (row.send_count >= settings.sends ||
          row.last_sent_at.getTime() + settings.resend * 1000 > Date.now()) return;
        challengeId = row.id;
        sendCount = row.send_count + 1;
        await client.query(`UPDATE notifications SET status='CANCELLED'
          WHERE user_id=$1 AND event_key LIKE $2 AND status IN ('PENDING','RETRY')`,
        [userId, `password-reset:${challengeId}:%`]);
      } else {
        if (current.rows[0]) await client.query(
          'UPDATE password_resets SET used_at=now() WHERE id=$1', [current.rows[0].id]);
        const inserted = await client.query<{ id: string }>(`
          INSERT INTO password_resets(user_id,purpose,token_hash,expires_at,recipient,
            subject_type,subject_id,last_sent_at,send_count)
          VALUES ($1,'RESET_PASSWORD','pending',now()+($2::int*interval '1 minute'),$3,
            'USER',$1,now(),1) RETURNING id
        `, [userId, settings.ttl, email]);
        challengeId = inserted.rows[0].id;
      }
      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      await client.query(`UPDATE password_resets SET token_hash=$2,attempts=0,
        expires_at=now()+($3::int*interval '1 minute'),last_sent_at=now(),
        send_count=$4 WHERE id=$1`,
      [challengeId, otpHash(challengeId, userId, code, 'RESET_PASSWORD'),
        settings.ttl, sendCount]);
      await client.query(`
        INSERT INTO notifications(user_id,recipient,channel,title,status,event_key,body)
        VALUES ($1,$2,'EMAIL','Đặt lại mật khẩu EcoBike','PENDING',$3,$4)
      `, [userId, email, `password-reset:${challengeId}:${randomUUID()}`,
        encryptNotification(`Mã đặt lại mật khẩu EcoBike của bạn: ${code}. Mã chỉ dùng một lần.`)]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id)
        VALUES ($1,'PASSWORD_RESET_REQUESTED','users',$1)`, [userId]);
    });
    return GENERIC_RESULT;
  }

  async reset(input: ResetPasswordDto): Promise<{ status: 'PASSWORD_RESET' }> {
    if (input.newPassword !== input.confirmPassword ||
      !/[A-Z]/.test(input.newPassword) || !/[a-z]/.test(input.newPassword) ||
      !/[0-9]/.test(input.newPassword) || !/[^A-Za-z0-9]/.test(input.newPassword)) {
      throw new BadRequestException('Mật khẩu cần 8–64 ký tự, chữ hoa, chữ thường, số và ký tự đặc biệt; xác nhận phải khớp.');
    }
    const newHash = await this.passwords.hash(input.newPassword);
    const email = input.email.trim().toLowerCase();
    const success = await this.transaction.run(async (client) => {
      const user = await client.query<{ id: string; status: string;
        email_verified_at: Date | null }>(`
        SELECT id,status,email_verified_at FROM users WHERE lower(email)=$1 FOR UPDATE
      `, [email]);
      if (user.rowCount !== 1 || user.rows[0].status !== 'ACTIVE' ||
        !user.rows[0].email_verified_at) return false;
      const userId = user.rows[0].id;
      const challenge = await client.query<{ id: string; token_hash: string;
        expires_at: Date; attempts: number }>(`
        SELECT id,token_hash,expires_at,attempts FROM password_resets
        WHERE user_id=$1 AND purpose='RESET_PASSWORD' AND used_at IS NULL
        ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE
      `, [userId]);
      if (!challenge.rows[0]) return false;
      const row = challenge.rows[0];
      const settings = await this.settings(client);
      if (row.expires_at <= new Date() || row.attempts >= settings.attempts) return false;
      if (!otpMatches(row.id, userId, input.code, row.token_hash, 'RESET_PASSWORD')) {
        await client.query('UPDATE password_resets SET attempts=attempts+1 WHERE id=$1', [row.id]);
        return false;
      }
      await client.query(`UPDATE users SET password_hash=$2,password_changed_at=now(),
        must_change_password=false,temporary_password_expires_at=NULL,
        failed_login_attempts=0,last_failed_login_at=NULL,login_blocked_until=NULL
        WHERE id=$1 AND status='ACTIVE'`, [userId, newHash]);
      await client.query('UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1 AND revoked_at IS NULL',
        [userId]);
      await client.query('UPDATE password_resets SET used_at=now() WHERE user_id=$1 AND used_at IS NULL',
        [userId]);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id)
        VALUES ($1,'PASSWORD_RESET','users',$1)`, [userId]);
      await this.notifications.enqueuePasswordChanged(client, userId, email);
      return true;
    });
    if (!success) throw new BadRequestException('Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hiệu lực.');
    return { status: 'PASSWORD_RESET' };
  }
}
