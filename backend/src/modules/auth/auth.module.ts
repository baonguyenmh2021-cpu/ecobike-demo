import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthController } from './auth.controller';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import { PasswordHashService } from './password-hash.service';
import { SessionService } from './session.service';
import { ChangePasswordService } from './change-password.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RbacService } from '../rbac/rbac.service';
import { SessionGuard } from './session.guard';
import { PermissionGuard } from './permission.guard';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [AuthRepository, AuthService, PasswordHashService, SessionService,
    ChangePasswordService, NotificationsService, RbacService,
    SessionGuard, PermissionGuard],
  exports: [SessionGuard, PermissionGuard],
})
export class AuthModule {}
