import { BadRequestException, Body, Controller, Get, Headers, Param,
  Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { InventoryIssueService } from './inventory-issue.service';
import { IssueReservationDto } from './dto/issue-reservation.dto';

function id(value: string) {
  if (!/^[1-9]\d*$/.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new BadRequestException('ID không hợp lệ.');
  }
  return value;
}

@Controller('inventory/reservations')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC28')
export class InventoryController {
  constructor(private readonly inventory: InventoryIssueService,
    private readonly sessions: SessionService) {}

  @Get()
  list(@Query('page') page?: string) {
    if (page && !/^[1-9]\d{0,5}$/.test(page)) throw new BadRequestException('Trang không hợp lệ.');
    return this.inventory.list(Number(page ?? 1));
  }

  @Get(':id/vehicles')
  vehicles(@Param('id') value: string) { return this.inventory.vehicles(id(value)); }

  @Get(':id')
  detail(@Param('id') value: string) { return this.inventory.detail(id(value)); }

  @Post(':id/issue')
  issue(@Param('id') value: string, @Body() input: IssueReservationDto,
    @Req() request: { auth: { user: { id: string } } },
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined) {
    const token = this.sessions.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException();
    this.sessions.requireCsrf(token, csrf);
    return this.inventory.issue(id(value), input.vehicleUnitId,
      request.auth.user.id);
  }
}
