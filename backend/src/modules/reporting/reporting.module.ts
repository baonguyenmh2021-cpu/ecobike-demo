import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../../database/database.module';
import { ReportingController } from './reporting.controller';
import { InventoryReportService } from './inventory-report.service';

@Module({imports: [AuthModule, DatabaseModule], controllers: [ReportingController], providers: [InventoryReportService]})
export class ReportingModule {}
