import { BadRequestException, Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { InventoryReportService } from './inventory-report.service';
import { inventoryReportQuery } from './inventory-report.query';

@Controller('reports/inventory')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC53')
export class ReportingController {
  constructor(private readonly reports: InventoryReportService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Query() query: Record<string, unknown>) { return this.reports.read(inventoryReportQuery(query)); }
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(@Param('id') id: string, @Query() query: Record<string, unknown>) {
    if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > 9223372036854775807n) throw new BadRequestException('ID không hợp lệ.');
    const q = inventoryReportQuery(query);
    if (q.page !== 1 || q.sku) throw new BadRequestException('Chi tiết dùng ID, không dùng trang SKU hoặc bộ lọc SKU.');
    return this.reports.read(q, id);
  }
}
