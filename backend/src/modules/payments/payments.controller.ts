import { BadRequestException, Body, Controller, Get, Headers, Param, Post,
  Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { PaymentsService } from './payments.service';
import { ConfirmBankTransferDto } from './dto/confirm-bank-transfer.dto';

function id(value: string) {
  if (!/^[1-9]\d*$/.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new BadRequestException('ID đơn không hợp lệ.');
  }
  return value;
}

@Controller('staff/payments')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC12')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService,
    private readonly sessions: SessionService) {}

  @Get()
  list(@Query('page') page?: string) {
    if (page && !/^[1-9]\d{0,5}$/.test(page)) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    return this.payments.list(Number(page ?? 1));
  }

  @Get(':orderId')
  detail(@Param('orderId') value: string) { return this.payments.detail(id(value)); }

  @Post(':orderId/bank-transfer')
  confirm(@Param('orderId') value: string, @Body() input: ConfirmBankTransferDto,
    @Req() request: { auth: { user: { id: string } } },
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key: string | undefined) {
    const token = this.sessions.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException();
    this.sessions.requireCsrf(token, csrf);
    return this.payments.confirmBankTransfer(id(value), input, key ?? '',
      request.auth.user.id);
  }
}
