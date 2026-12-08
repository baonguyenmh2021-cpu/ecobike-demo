import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../../database/database.module';
import { ReportingController } from './reporting.controller';
import { InventoryReportService } from './inventory-report.service';
import { RevenueReportController } from './revenue-report.controller';
import { RevenueReportService } from './revenue-report.service';
import { FinanceReportService } from './finance-report.service';
import { FinanceReportController } from './finance-report.controller';
import { ReportExportService } from './report-export.service';
import { ReportExportController } from './report-export.controller';
import { ProfitReportController } from './profit-report.controller';
import { ProfitReportService } from './profit-report.service';
import { ProfitExportService } from './profit-export.service';
import { ExpenseReadService } from './expense-read.service';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [
    ReportingController,
    RevenueReportController,
    FinanceReportController,
    ReportExportController,
    ProfitReportController,
  ],
  providers: [
    ExpenseReadService,
    InventoryReportService,
    RevenueReportService,
    FinanceReportService,
    ReportExportService,
    ProfitReportService,
    ProfitExportService,
  ],
  exports: [RevenueReportService, ExpenseReadService],
})
export class ReportingModule {}
