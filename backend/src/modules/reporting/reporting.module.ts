import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../../database/database.module';
import { ReportingController } from './reporting.controller';
import { InventoryReportService } from './inventory-report.service';
import {RevenueReportController} from './revenue-report.controller';
import {RevenueReportService} from './revenue-report.service';
import {FinanceReportService} from './finance-report.service';
import {FinanceReportController} from './finance-report.controller';

@Module({imports: [AuthModule, DatabaseModule], controllers: [ReportingController,RevenueReportController,FinanceReportController], providers: [InventoryReportService,RevenueReportService,FinanceReportService]})
export class ReportingModule {}
