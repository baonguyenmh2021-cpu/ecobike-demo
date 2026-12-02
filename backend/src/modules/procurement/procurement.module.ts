import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';
import { ApprovalsModule } from '../approvals/approvals.module';
@Module({imports: [DatabaseModule, AuthModule, ApprovalsModule], controllers: [ProcurementController], providers: [ProcurementService]})
export class ProcurementModule {}
