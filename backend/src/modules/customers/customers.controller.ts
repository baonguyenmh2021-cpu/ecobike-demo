import { Body, Controller, Get, Headers, Patch, Post, Req, UseGuards,
  UnauthorizedException } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { CustomerProfileService } from './customer-profile.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { EmailChangeDto, VerifyEmailChangeDto } from './dto/email-change.dto';

interface AuthenticatedRequest {
  auth: { user: { id: string } };
}

@Controller('customers/me')
@Permissions('UC09')
@UseGuards(SessionGuard, PermissionGuard)
export class CustomersController {
  constructor(private readonly profiles: CustomerProfileService,
    private readonly sessions: SessionService) {}

  private writeToken(cookie: string | undefined, csrf: string | undefined): string {
    const token = this.sessions.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException('Phiên không hợp lệ.');
    this.sessions.requireCsrf(token, csrf);
    return token;
  }

  @Get()
  get(@Req() request: AuthenticatedRequest) {
    return this.profiles.get(request.auth.user.id);
  }

  @Patch()
  updateProfile(
    @Req() request: AuthenticatedRequest,
    @Body() input: UpdateProfileDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
  ) {
    return this.profiles.updateProfile(
      request.auth.user.id,
      this.writeToken(cookie, csrf),
      { fullName: input.fullName, phone: input.phone },
    );
  }

  @Post('email-change')
  requestEmailChange(@Req() request: AuthenticatedRequest,
    @Body() input: EmailChangeDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined) {
    return this.profiles.requestEmailChange(request.auth.user.id,
      this.writeToken(cookie, csrf), input.newEmail);
  }

  @Post('email-change/verify')
  verifyEmailChange(@Req() request: AuthenticatedRequest,
    @Body() input: VerifyEmailChangeDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined) {
    return this.profiles.verifyEmailChange(request.auth.user.id,
      this.writeToken(cookie, csrf), input.code);
  }
}
