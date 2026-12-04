import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../../database/database.module';
import { ReportingController } from './reporting.controller';
import { InventoryReportService } from './inventory-report.service';
import {RevenueReportController} from './revenue-report.controller';
import {RevenueReportService} from './revenue-report.service';

@Module({imports: [AuthModule, DatabaseModule], controllers: [ReportingController,RevenueReportController], providers: [InventoryReportService,RevenueReportService]})
export class ReportingModule {}
