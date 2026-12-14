import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { ProcurementController } from './procurement.controller';
import { ProcurementService } from './procurement.service';
import { ApprovalsModule } from '../approvals/approvals.module';
import { PurchaseBudgetModule } from '../settings/purchase-budget.module';
import { ProcurementStateModule } from './procurement-state.module';
import {DebtsModule} from '../debts/debts.module';
import {PurchaseClosureController} from './purchase-closure.controller';
import {PurchaseClosureService} from './purchase-closure.service';
@Module({imports: [DatabaseModule, AuthModule, ApprovalsModule,PurchaseBudgetModule,ProcurementStateModule,DebtsModule], controllers: [ProcurementController,PurchaseClosureController], providers: [ProcurementService,PurchaseClosureService]})
export class ProcurementModule {}
