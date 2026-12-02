import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { InventoryAlertsService } from './inventory-alerts.service';
import { StockNotificationsService } from '../notifications/stock-notifications.service';

@Controller('inventory/alerts')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC29')
export class InventoryAlertsController {
  constructor(private readonly alerts: InventoryAlertsService, private readonly notifications: StockNotificationsService) {}

  @Get('notifications')
  history(@Query() query: Record<string, string>) {
    const {page = '1', status = ''} = query;
    if (Object.keys(query).some(key => !['page', 'status'].includes(key)) ||
      typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page) ||
      !['', 'OPEN', 'RESOLVED', 'INVALIDATED'].includes(status)) {
      throw new BadRequestException('Bộ lọc thông báo không hợp lệ.');
    }
    return this.notifications.list(Number(page), status);
  }

  @Get()
  list(@Query() query: Record<string, string>) {
    const { page = '1', state = '', q = '' } = query;
    if (Object.keys(query).some(key => !['page', 'state', 'q'].includes(key)) ||
      typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page) ||
      !['', 'LOW', 'INCONSISTENT'].includes(state) || typeof q !== 'string' || q.length > 100) {
      throw new BadRequestException('Bộ lọc tồn kho không hợp lệ.');
    }
    return this.alerts.list(Number(page), state, q.trim());
  }
}
