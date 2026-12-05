import { Injectable, UnauthorizedException, HttpException, HttpStatus } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { TransactionService } from '../../database/transaction.service';
import { AuthRepository } from './auth.repository';
import { PasswordHashService } from './password-hash.service';
import { LoginDto } from './dto/login.dto';

const INVALID_CREDENTIALS = 'Định danh hoặc mật khẩu không chính xác.';

@Injectable()
export class AuthService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordHashService,
    private readonly transaction: TransactionService,
  ) {}

  async login(input: LoginDto): Promise<{
    token: string;
    user: { id: string; username: string; roleId: string };
    sessionScope: 'FULL' | 'PASSWORD_CHANGE_ONLY';
    expiresAt: Date;
  }> {
    const identifier = input.identifier.trim();
    if (!identifier) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    const candidate = await this.repository.findIdentifier(identifier);
    if (!candidate) {
      await this.passwords.burn(input.password);
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    const validPassword = await this.passwords.verify(input.password, candidate.password_hash);
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');

    const result = await this.transaction.run(async (client) => {
      const user = await this.repository.lockUser(client, candidate.id);
      if (!user || user.password_hash !== candidate.password_hash) {
        throw new UnauthorizedException(INVALID_CREDENTIALS);
      }
      if (user.login_blocked_until && user.login_blocked_until > new Date()) {
        throw new HttpException('Tài khoản tạm thời bị chặn. Vui lòng thử lại sau.', HttpStatus.TOO_MANY_REQUESTS);
      }
      if (user.status !== 'ACTIVE') {
        throw new UnauthorizedException(INVALID_CREDENTIALS);
      }
      const settings = await this.repository.settings(client);
      if (!validPassword) {
        const attempts = user.failed_login_attempts + 1;
        const blockedUntil = attempts >= settings.LOGIN_MAX_ATTEMPTS
          ? new Date(Date.now() + settings.LOGIN_BLOCK_MINUTES * 60_000)
          : null;
        await this.repository.recordFailedAttempt(client, user.id, attempts, blockedUntil);
        await this.repository.audit(client, user.id, 'LOGIN_FAILED');
        return { failure: true as const };
      }
      if (user.must_change_password &&
        (!user.temporary_password_expires_at || user.temporary_password_expires_at <= new Date())) {
        throw new UnauthorizedException(INVALID_CREDENTIALS);
      }
      const sessionScope = user.must_change_password ? 'PASSWORD_CHANGE_ONLY' as const : 'FULL' as const;
      const minutes = sessionScope === 'FULL'
        ? settings.SESSION_ABSOLUTE_HOURS * 60
        : settings.LIMITED_SESSION_MINUTES;
      const expiresAt = new Date(Math.min(Date.now() + minutes * 60_000,
        user.must_change_password ? user.temporary_password_expires_at!.getTime() : Infinity));
      await this.repository.resetFailedAttempts(client, user.id);
      await this.repository.createSession(client, user.id, tokenHash, sessionScope, expiresAt);
      await this.repository.audit(client, user.id, 'LOGIN_SUCCESS');
      return {
        failure: false as const,
        user: { id: user.id, username: user.username, roleId: user.role_id },
        sessionScope,
        expiresAt,
      };
    });
    if (result.failure) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    return { token, user: result.user, sessionScope: result.sessionScope,
      expiresAt: result.expiresAt };
  }
}
