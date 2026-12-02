import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionGuard } from '../auth/session.guard';
import { DebtsService } from './debts.service';

@Controller('debts')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC40')
export class DebtsController {
  constructor(private readonly debts: DebtsService) {}

  @Get()
  list(@Query() query: Record<string, string | undefined>) {
    const allowed = ['page', 'partyType', 'status', 'overdue'];
    if (Object.keys(query).some((key) => !allowed.includes(key))) {
      throw new BadRequestException('Bộ lọc công nợ không hợp lệ.');
    }
    if (query.page && !/^[1-9]\d{0,5}$/.test(query.page)) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    if (query.partyType && !['CUSTOMER', 'SUPPLIER'].includes(query.partyType)) {
      throw new BadRequestException('Đối tượng công nợ không hợp lệ.');
    }
    if (query.status && !/^[A-Z_]{2,30}$/.test(query.status)) {
      throw new BadRequestException('Trạng thái công nợ không hợp lệ.');
    }
    if (query.overdue && !['true', 'false'].includes(query.overdue)) {
      throw new BadRequestException('Bộ lọc quá hạn không hợp lệ.');
    }
    return this.debts.list(Number(query.page ?? 1), query.partyType ?? null,
      query.status ?? null, query.overdue === 'true' ? true : query.overdue === 'false' ? false : null);
  }
}
