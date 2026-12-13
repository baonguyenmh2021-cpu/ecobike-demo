import { Body, Controller, Get, Headers, HttpCode, Post, Req, Res,
  UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ChangePasswordService } from './change-password.service';
import { SessionGuard } from './session.guard';
import { PermissionGuard } from './permission.guard';
import { Permissions } from './permissions.decorator';
import { RegistrationService } from './registration.service';
import { RegisterDto } from './dto/register.dto';
import { VerifyAccountDto } from './dto/verify-account.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { PasswordRecoveryService } from './password-recovery.service';
import { RequestPasswordResetDto } from './dto/request-password-reset.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

interface CookieResponse {
  cookie(name: string, value: string, options: Record<string, unknown>): unknown;
  clearCookie(name: string, options: Record<string, unknown>): unknown;
}

function baseCookieOptions(
  path: string,
  httpOnly: boolean,
  expiresAt?: Date,
): Record<string, unknown> {
  return {
    httpOnly,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' &&
      process.env.COOKIE_SAME_SITE === 'none' ? 'none' : 'lax',
    path,
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

function cookieOptions(expiresAt?: Date): Record<string, unknown> {
  return baseCookieOptions('/api', true, expiresAt);
}

function sessionHintCookieOptions(expiresAt?: Date): Record<string, unknown> {
  return baseCookieOptions('/', false, expiresAt);
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly passwordChanges: ChangePasswordService,
    private readonly registrations: RegistrationService,
    private readonly recovery: PasswordRecoveryService,
  ) {}

  @Post('register')
  async register(@Body() input: RegisterDto) {
    return this.registrations.register(input);
  }

  @Post('verify')
  @HttpCode(200)
  async verify(@Body() input: VerifyAccountDto) {
    return this.registrations.verify(input);
  }

  @Post('resend-verification')
  @HttpCode(200)
  async resendVerification(@Body() input: ResendVerificationDto) {
    return this.registrations.resend(input.email);
  }

  @Post('request-password-reset')
  @HttpCode(200)
  async requestPasswordReset(@Body() input: RequestPasswordResetDto) {
    return this.recovery.request(input.email);
  }

  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(@Body() input: ResetPasswordDto) {
    return this.recovery.reset(input);
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() input: LoginDto, @Res({ passthrough: true }) response: CookieResponse) {
    const result = await this.auth.login(input);
    response.cookie('ecobike_session', result.token, cookieOptions(result.expiresAt));
    response.cookie('ecobike_session_hint', '1', sessionHintCookieOptions(result.expiresAt));
    return {
      user: result.user,
      sessionScope: result.sessionScope,
      expiresAt: result.expiresAt,
    };
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@Req() request: { auth?: Awaited<ReturnType<SessionService['me']>> }) {
    return request.auth;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Res({ passthrough: true }) response: CookieResponse,
  ): Promise<void> {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    await this.sessions.logout(token);
    response.clearCookie('ecobike_session', cookieOptions());
    response.clearCookie('ecobike_session_hint', sessionHintCookieOptions());
  }

  @Post('change-password')
  @HttpCode(200)
  @Permissions('UC03')
  @UseGuards(SessionGuard, PermissionGuard)
  async changePassword(
    @Body() input: ChangePasswordDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Res({ passthrough: true }) response: CookieResponse,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    await this.passwordChanges.change(token, input);
    response.clearCookie('ecobike_session', cookieOptions());
    response.clearCookie('ecobike_session_hint', sessionHintCookieOptions());
    return { status: 'PASSWORD_CHANGED', reauthenticationRequired: true };
  }
}
