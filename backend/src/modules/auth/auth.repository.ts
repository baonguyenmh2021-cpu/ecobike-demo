import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';

export interface LoginUser {
  id: string;
  username: string;
  email: string | null;
  email_verified_at: Date | null;
  role_id: string;
  status: string;
  password_hash: string;
  failed_login_attempts: number;
  login_blocked_until: Date | null;
  must_change_password: boolean;
  temporary_password_expires_at: Date | null;
}

export interface CurrentSession {
  id: string;
  user_id: string;
  username: string;
  role_id: string;
  session_scope: string;
  expires_at: Date;
}

@Injectable()
export class AuthRepository {
  constructor(private readonly database: DatabaseService) {}

  async findIdentifier(identifier: string): Promise<LoginUser | null> {
    const result = await this.database.query<LoginUser>(`
      SELECT id, username, email, email_verified_at, role_id, status, password_hash,
             failed_login_attempts, login_blocked_until,
             must_change_password, temporary_password_expires_at
      FROM users
      WHERE lower(username) = lower($1) OR lower(email) = lower($1)
      LIMIT 2
    `, [identifier]);
    return result.rows.length === 1 ? result.rows[0] : null;
  }

  async lockUser(client: PoolClient, id: string): Promise<LoginUser | null> {
    const result = await client.query<LoginUser>(`
      SELECT id, username, email, email_verified_at, role_id, status, password_hash,
             failed_login_attempts, login_blocked_until,
             must_change_password, temporary_password_expires_at
      FROM users WHERE id = $1 FOR UPDATE
    `, [id]);
    return result.rows[0] ?? null;
  }

  async findUserById(id: string): Promise<LoginUser | null> {
    const result = await this.database.query<LoginUser>(`
      SELECT id, username, email, email_verified_at, role_id, status,
        password_hash, failed_login_attempts, login_blocked_until,
        must_change_password, temporary_password_expires_at
      FROM users WHERE id=$1
    `, [id]);
    return result.rows[0] ?? null;
  }

  async settings(client: PoolClient): Promise<Record<string, number>> {
    const keys = ['LOGIN_MAX_ATTEMPTS', 'LOGIN_BLOCK_MINUTES',
      'SESSION_ABSOLUTE_HOURS', 'LIMITED_SESSION_MINUTES'];
    const result = await client.query<{ setting_key: string; setting_value: string }>(
      'SELECT setting_key, setting_value FROM system_settings WHERE setting_key = ANY($1)',
      [keys],
    );
    const settings = Object.fromEntries(result.rows.map((row) => [
      row.setting_key, Number(row.setting_value),
    ]));
    if (keys.some((key) => !Number.isSafeInteger(settings[key]) || settings[key] <= 0)) {
      throw new Error('Invalid authentication settings');
    }
    return settings;
  }

  async recordFailedAttempt(client: PoolClient, id: string, attempts: number,
    blockedUntil: Date | null): Promise<void> {
    await client.query(`
      UPDATE users SET failed_login_attempts=$2, last_failed_login_at=now(),
        login_blocked_until=$3 WHERE id=$1
    `, [id, attempts, blockedUntil]);
  }

  async resetFailedAttempts(client: PoolClient, id: string): Promise<void> {
    await client.query(`
      UPDATE users SET failed_login_attempts=0, last_failed_login_at=NULL,
        login_blocked_until=NULL WHERE id=$1
    `, [id]);
  }

  async createSession(client: PoolClient, userId: string, tokenHash: string,
    scope: string, expiresAt: Date): Promise<void> {
    await client.query(`
      INSERT INTO auth_sessions(user_id, session_token_hash, session_scope, expires_at)
      VALUES ($1,$2,$3,$4)
    `, [userId, tokenHash, scope, expiresAt]);
  }

  async audit(client: PoolClient, userId: string, action: string): Promise<void> {
    await client.query(`
      INSERT INTO audit_logs(user_id, action, entity, entity_id)
      VALUES ($1,$2,'users',$1)
    `, [userId, action]);
  }

  async findSession(tokenHash: string, client?: PoolClient,liveClock=false): Promise<CurrentSession | null> {
      // Explicit caller revalidation must not keep BEGIN's old clock after lock waits.
      const clock=liveClock?'clock_timestamp()':'now()';
    const sql = `
      SELECT s.id,s.user_id,u.username,u.role_id,s.session_scope,s.expires_at
      FROM auth_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.session_token_hash=$1 AND s.revoked_at IS NULL
          AND s.expires_at>${clock} AND u.status='ACTIVE'
          AND s.last_activity_at > ${clock} -
          (SELECT setting_value::int FROM system_settings
           WHERE setting_key='SESSION_IDLE_MINUTES') * interval '1 minute'
    `;
    const result = client
      ? await client.query<CurrentSession>(sql, [tokenHash])
      : await this.database.query<CurrentSession>(sql, [tokenHash]);
    return result.rows[0] ?? null;
  }

  async touchSession(id: string): Promise<void> {
    await this.database.query(`
      UPDATE auth_sessions SET last_activity_at=now()
      WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()
    `, [id]);
  }

  async revokeAllSessions(client: PoolClient, userId: string): Promise<void> {
    // BEGIN may precede a login that commits while this caller waits for users.
    // Revocation must be at actual execution time, never before created_at.
    await client.query(`
      UPDATE auth_sessions SET revoked_at=clock_timestamp()
      WHERE user_id=$1 AND revoked_at IS NULL
    `, [userId]);
  }
  async revokeForRbacChange(client:PoolClient,userIds:string[]):Promise<void>{
    await client.query('UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE user_id=ANY($1::bigint[]) AND revoked_at IS NULL',[userIds]);
  }

  async replacePassword(client: PoolClient, userId: string, oldHash: string,
    newHash: string): Promise<boolean> {
    const result = await client.query(`
      UPDATE users SET password_hash=$3,password_changed_at=now(),
        must_change_password=false,temporary_password_expires_at=NULL,
        failed_login_attempts=0,last_failed_login_at=NULL,login_blocked_until=NULL
      WHERE id=$1 AND password_hash=$2 AND status='ACTIVE'
    `, [userId, oldHash, newHash]);
    return result.rowCount === 1;
  }

  async invalidateResetChallenges(client: PoolClient, userId: string): Promise<void> {
    await client.query(`
      UPDATE password_resets SET used_at=now()
      WHERE user_id=$1 AND used_at IS NULL
    `, [userId]);
  }

  async resetStaffCredential(client:PoolClient,userId:string,passwordHash:string,expiresAt:Date){
    await client.query('UPDATE users SET password_hash=$2,must_change_password=true,temporary_password_expires_at=$3,password_changed_at=clock_timestamp() WHERE id=$1',[userId,passwordHash,expiresAt]);
    await this.revokeAllSessions(client,userId);
    await client.query('UPDATE password_resets SET used_at=clock_timestamp() WHERE user_id=$1 AND used_at IS NULL',[userId]);
  }
}
