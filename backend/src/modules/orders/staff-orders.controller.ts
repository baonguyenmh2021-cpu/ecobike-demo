import { BadRequestException, Controller, Get, Headers, Param, Patch,
  Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { StaffOrdersService } from './staff-orders.service';

function id(value: string) {
  if (!/^[1-9]\d*$/.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new BadRequestException('ID đơn không hợp lệ.');
  }
  return value;
}

@Controller('staff/orders')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC20')
export class StaffOrdersController {
  constructor(private readonly orders: StaffOrdersService,
    private readonly sessions: SessionService) {}

  @Get()
  list(@Query('page') page?: string, @Query('status') status?: string) {
    if (page && !/^[1-9]\d{0,5}$/.test(page)) throw new BadRequestException('Trang không hợp lệ.');
    if (status && !/^[A-Z_]{2,32}$/.test(status)) {
      throw new BadRequestException('Trạng thái không hợp lệ.');
    }
    return this.orders.list(Number(page ?? 1), status ?? null);
  }

  @Get(':id')
  detail(@Param('id') value: string) { return this.orders.detail(id(value)); }

  @Patch(':id/confirm')
  confirm(@Param('id') value: string,
    @Req() request: { auth: { user: { id: string } } },
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined) {
    const token = this.sessions.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException();
    this.sessions.requireCsrf(token, csrf);
    return this.orders.confirm(id(value), request.auth.user.id);
  }
}
