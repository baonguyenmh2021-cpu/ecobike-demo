import { BadRequestException, Body, Controller, Get, Headers, Param, Post,
  Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { RefundsService } from './refunds.service';
import { CreateRefundDto, SettleRefundDto } from './dto/refund.dto';

function numericId(value: string) {
  if (!/^[1-9]\d*$/.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new BadRequestException('ID không hợp lệ.');
  }
  return value;
}

@Controller('staff/refunds')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC42')
export class RefundsController {
  constructor(private readonly refunds: RefundsService,
    private readonly sessions: SessionService) {}

  @Get()
  list(@Query('page') page?: string) {
    if (page && !/^[1-9]\d{0,5}$/.test(page)) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    return this.refunds.list(Number(page ?? 1));
  }

  @Get(':refundId')
  detail(@Param('refundId') value: string) {
    return this.refunds.detail(numericId(value));
  }

  @Post()
  create(@Body() input: CreateRefundDto,
    @Req() request: { auth: { user: { id: string } } },
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key: string | undefined) {
    this.requireCsrf(cookie, csrf);
    return this.refunds.create(input, key ?? '', request.auth.user.id);
  }

  @Post(':refundId/settle')
  settle(@Param('refundId') value: string, @Body() input: SettleRefundDto,
    @Req() request: { auth: { user: { id: string } } },
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key: string | undefined) {
    this.requireCsrf(cookie, csrf);
    return this.refunds.settle(numericId(value), input, key ?? '',
      request.auth.user.id);
  }

  private requireCsrf(cookie: string | undefined, csrf: string | undefined) {
    const token = this.sessions.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException();
    this.sessions.requireCsrf(token, csrf);
  }
}
