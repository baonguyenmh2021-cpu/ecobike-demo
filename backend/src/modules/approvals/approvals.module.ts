import { Module } from '@nestjs/common';
import { PurchaseApprovalRequestsService } from './purchase-approval-requests.service';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { ProcurementStateModule } from '../procurement/procurement-state.module';
import { PurchaseApprovalService } from './purchase-approval.service';
import { PurchaseApprovalController,LargePurchaseApprovalController } from './purchase-approval.controller';
import { PurchaseBudgetModule } from '../settings/purchase-budget.module';
import {ProductApprovalRequestsService} from './product-approval-requests.service';
@Module({imports:[DatabaseModule,AuthModule,ProcurementStateModule,PurchaseBudgetModule],providers: [PurchaseApprovalRequestsService,PurchaseApprovalService,ProductApprovalRequestsService],
  controllers:[PurchaseApprovalController,LargePurchaseApprovalController],exports: [PurchaseApprovalRequestsService,ProductApprovalRequestsService]})
export class ApprovalsModule {}
