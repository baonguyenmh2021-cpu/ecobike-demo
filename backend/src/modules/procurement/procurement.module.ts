import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';
import { ApprovalsModule } from '../approvals/approvals.module';
import { PurchaseBudgetModule } from '../settings/purchase-budget.module';
@Module({imports: [DatabaseModule, AuthModule, ApprovalsModule,PurchaseBudgetModule], controllers: [ProcurementController], providers: [ProcurementService]})
export class ProcurementModule {}
