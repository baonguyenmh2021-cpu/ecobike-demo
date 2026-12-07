import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthController } from './auth.controller';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import { PasswordHashService } from './password-hash.service';
import { SessionService } from './session.service';
import { ChangePasswordService } from './change-password.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { RegistrationService } from './registration.service';
import { PasswordRecoveryService } from './password-recovery.service';
import { RbacService } from '../rbac/rbac.service';
import { SessionGuard } from './session.guard';
import { PermissionGuard } from './permission.guard';
import {StaffCredentialsService} from './staff-credentials.service';
import {StaffResetController,StaffResetService} from './staff-reset';

@Module({
  imports: [DatabaseModule, NotificationsModule],
  controllers: [AuthController,StaffResetController],
  providers: [AuthRepository, AuthService, PasswordHashService, SessionService,
    ChangePasswordService, RegistrationService, PasswordRecoveryService, RbacService,
    SessionGuard, PermissionGuard,StaffCredentialsService,StaffResetService],
  exports: [SessionService, SessionGuard, PermissionGuard,StaffCredentialsService,RbacService],
})
export class AuthModule {}
