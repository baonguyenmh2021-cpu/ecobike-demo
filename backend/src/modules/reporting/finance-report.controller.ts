import {Controller,Get,Header,Query,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {PermissionGuard} from '../auth/permission.guard';
import {Permissions} from '../auth/permissions.decorator';
import {financeReportQuery} from './finance-report.query';
import {FinanceReportService} from './finance-report.service';
@Controller('reports/finance')
@UseGuards(SessionGuard,PermissionGuard)
@Permissions('UC44')
export class FinanceReportController {
 constructor(private readonly reports:FinanceReportService){}
 @Get()
 @Header('Cache-Control','private, no-store')
 read(@Query() q:Record<string,unknown>){return this.reports.read(financeReportQuery(q));}
}
