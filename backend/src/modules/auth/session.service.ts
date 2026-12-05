import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { AuthRepository } from './auth.repository';
import { TransactionService } from '../../database/transaction.service';
import { RbacService } from '../rbac/rbac.service';
import type {PoolClient} from 'pg';

const COOKIE_NAME = 'ecobike_session';

function cookieValue(header: string | undefined): string | null {
  const entry = header?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`));
  return entry ? entry.slice(COOKIE_NAME.length + 1) : null;
}

function csrfFor(token: string): string {
  return createHmac('sha256', token).update('ecobike-csrf-v1').digest('base64url');
}

@Injectable()
export class SessionService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly transaction: TransactionService,
    private readonly rbac: RbacService,
  ) {}

  // Caller holds the actor user lock and shared RBAC graph lock for writes.
  // No separate pool read, touch, token/CSRF disclosure or session resurrection.
  async requirePermissionOnClient(client:PoolClient,token:string|null,actor:string,permission:string){
    const session=await this.requireFullSessionOnClient(client,token,actor);
    if(!(await this.rbac.effectivePermissions(session.role_id,client)).includes(permission))throw new ForbiddenException('Bạn không có quyền thực hiện thao tác.');
  }

  async requireFullSessionOnClient(client:PoolClient,token:string|null,actor:string){
    if(!token)throw new UnauthorizedException('Phiên không hợp lệ.');
    const session=await this.repository.findSession(createHash('sha256').update(token).digest('hex'),client,true);
    if(!session||String(session.user_id)!==actor)throw new UnauthorizedException('Phiên không còn hợp lệ.');
    if(session.session_scope!=='FULL')throw new ForbiddenException('Cần phiên đăng nhập đầy đủ.');
    return session;
  }

  tokenFromCookie(header: string | undefined): string | null {
    const token = cookieValue(header);
    return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  }

  // UC62 owns the status transition and user lock; auth owns session mutation.
  async revokeForAccountLock(client:PoolClient,userId:string):Promise<void> {
    await this.repository.revokeAllSessions(client,userId);
  }
  async revokeForRbacChange(client:PoolClient,userIds:string[]):Promise<void>{
    await this.repository.revokeForRbacChange(client,userIds);
  }

  requireCsrf(token: string | null, header: string | undefined): void {
    if (!token) return;
    const expected = Buffer.from(csrfFor(token));
    const actual = Buffer.from(header ?? '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new ForbiddenException('CSRF không hợp lệ.');
    }
  }

  async me(token: string | null) {
    if (!token) throw new UnauthorizedException('Phiên không hợp lệ.');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const session = await this.repository.findSession(tokenHash);
    if (!session) throw new UnauthorizedException('Phiên không hợp lệ.');
    await this.repository.touchSession(session.id);
    const effective = await this.rbac.effectivePermissions(session.role_id);
    const permissions = session.session_scope === 'PASSWORD_CHANGE_ONLY'
      ? effective.filter((code) => code === 'UC02' || code === 'UC03')
      : effective;
    return {
      user: { id: session.user_id, username: session.username, roleId: session.role_id },
      sessionScope: session.session_scope,
      permissions,
      csrfToken: csrfFor(token),
      expiresAt: session.expires_at,
    };
  }

  async logout(token: string | null): Promise<void> {
    if (!token) return;
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const session = await this.repository.findSession(tokenHash);
    if (!session) return;
    await this.transaction.run(async (client) => {
      const user = await this.repository.lockUser(client, session.user_id);
      if (!user) return;
      const current = await this.repository.findSession(tokenHash, client);
      if (!current) return;
      await this.repository.revokeAllSessions(client, user.id);
      await this.repository.audit(client, user.id, 'LOGOUT_ALL');
    });
  }
}
