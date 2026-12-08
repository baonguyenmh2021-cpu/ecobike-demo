import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { ReportingModule } from '../reporting/reporting.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [AuthModule, DatabaseModule, ReportingModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
