import {Controller,Get,Header,Query,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {PermissionGuard} from '../auth/permission.guard';
import {Permissions} from '../auth/permissions.decorator';
import {RevenueReportService} from './revenue-report.service';
import {revenueReportQuery} from './revenue-report.query';
@Controller('reports/revenue')
@UseGuards(SessionGuard,PermissionGuard)
@Permissions('UC52')
export class RevenueReportController {
 constructor(private readonly reports:RevenueReportService) {}
 @Get()
 @Header('Cache-Control','private, no-store')
 read(@Query() query:Record<string,unknown>) {return this.reports.read(revenueReportQuery(query));}
}
