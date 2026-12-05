import { BadRequestException, ConflictException, HttpException, HttpStatus,
  Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { TransactionService } from '../../database/transaction.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthRepository } from './auth.repository';
import { ChangePasswordDto } from './dto/change-password.dto';
import { PasswordHashService } from './password-hash.service';

@Injectable()
export class ChangePasswordService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordHashService,
    private readonly transaction: TransactionService,
    private readonly notifications: NotificationsService,
  ) {}

  async change(token: string | null, input: ChangePasswordDto): Promise<void> {
    if (!token) throw new UnauthorizedException('Phiên không hợp lệ.');
    const hash = createHash('sha256').update(token).digest('hex');
    const session = await this.repository.findSession(hash);
    if (!session) throw new UnauthorizedException('Phiên không hợp lệ.');
    if (input.newPassword !== input.confirmPassword) {
      throw new BadRequestException('Mật khẩu xác nhận không khớp.');
    }
    if (input.newPassword.length < 8 || input.newPassword.length > 64 ||
      !/[A-Z]/.test(input.newPassword) || !/[a-z]/.test(input.newPassword) ||
      !/[0-9]/.test(input.newPassword) || !/[^A-Za-z0-9]/.test(input.newPassword) ||
      input.newPassword === input.currentPassword) {
      throw new BadRequestException('Mật khẩu mới không đáp ứng chính sách bảo mật.');
    }
    const candidate = await this.repository.findUserById(session.user_id);
    if (!candidate) throw new UnauthorizedException('Phiên không hợp lệ.');
    const validCurrent = await this.passwords.verify(input.currentPassword, candidate.password_hash);
    const newHash = validCurrent ? await this.passwords.hash(input.newPassword) : null;

    const outcome = await this.transaction.run(async (client) => {
      const user = await this.repository.lockUser(client, session.user_id);
      if (!user || !await this.repository.findSession(hash, client, true) ||
        user.must_change_password && (!user.temporary_password_expires_at || user.temporary_password_expires_at <= new Date())) {
        throw new UnauthorizedException('Phiên không hợp lệ.');
      }
      if (user.password_hash !== candidate.password_hash) {
        throw new ConflictException('Mật khẩu đã thay đổi. Vui lòng đăng nhập lại.');
      }
      if (user.login_blocked_until && user.login_blocked_until > new Date()) {
        throw new HttpException('Tài khoản tạm thời bị chặn.', HttpStatus.TOO_MANY_REQUESTS);
      }
      if (!validCurrent) {
        const settings = await this.repository.settings(client);
        const attempts = user.failed_login_attempts + 1;
        const blockedUntil = attempts >= settings.LOGIN_MAX_ATTEMPTS
          ? new Date(Date.now() + settings.LOGIN_BLOCK_MINUTES * 60_000) : null;
        await this.repository.recordFailedAttempt(client, user.id, attempts, blockedUntil);
        await this.repository.audit(client, user.id, 'PASSWORD_CHANGE_FAILED');
        return false;
      }
      if (!newHash || !await this.repository.replacePassword(client, user.id,
        user.password_hash, newHash)) {
        throw new ConflictException('Mật khẩu đã thay đổi. Vui lòng đăng nhập lại.');
      }
      await this.repository.revokeAllSessions(client, user.id);
      await this.repository.invalidateResetChallenges(client, user.id);
      await this.repository.audit(client, user.id, 'PASSWORD_CHANGED');
      if (user.email && user.email_verified_at) {
        await this.notifications.enqueuePasswordChanged(client, user.id, user.email);
      }
      return true;
    });
    if (!outcome) throw new BadRequestException('Mật khẩu hiện tại không chính xác.');
  }
}
