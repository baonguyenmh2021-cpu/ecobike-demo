import {StockCountApprovalRequestsService} from './stock-count-approval-requests.service';
import {RbacApprovalRequestsService} from './rbac-approval-requests.service';
import {StaffApprovalRequestsService} from './staff-approval-requests.service';
import { Module } from '@nestjs/common';
import { PurchaseApprovalRequestsService } from './purchase-approval-requests.service';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { ProcurementStateModule } from '../procurement/procurement-state.module';
import { PurchaseApprovalService } from './purchase-approval.service';
import { PurchaseApprovalController,LargePurchaseApprovalController } from './purchase-approval.controller';
import { PurchaseBudgetModule } from '../settings/purchase-budget.module';
import {ProductApprovalRequestsService} from './product-approval-requests.service';
@Module({imports:[DatabaseModule,AuthModule,ProcurementStateModule,PurchaseBudgetModule],providers: [StaffApprovalRequestsService,RbacApprovalRequestsService,StockCountApprovalRequestsService,PurchaseApprovalRequestsService,PurchaseApprovalService,ProductApprovalRequestsService],
  controllers:[PurchaseApprovalController,LargePurchaseApprovalController],exports: [StaffApprovalRequestsService,RbacApprovalRequestsService,StockCountApprovalRequestsService,PurchaseApprovalRequestsService,ProductApprovalRequestsService]})
export class ApprovalsModule {}
