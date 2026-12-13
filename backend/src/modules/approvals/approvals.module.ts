import {ReceiptDispositionRequestsService} from './receipt-disposition-requests.service';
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
import { PosStateModule } from '../orders/pos-state.module';
import { ReturnsStateModule } from '../returns/returns-state.module';
import { WarrantiesStateModule } from '../warranties/warranties-state.module';
import { DiscountExceptionController } from './discount-exception.controller';
import { DiscountExceptionService } from './discount-exception.service';
import { ReturnsApprovalController } from './returns-approval.controller';
import { ReturnsApprovalService } from './returns-approval.service';
import { AfterSalesExceptionsController } from './after-sales-exceptions.controller';
import { AfterSalesExceptionsService } from './after-sales-exceptions.service';
@Module({imports:[DatabaseModule,AuthModule,ProcurementStateModule,PurchaseBudgetModule,PosStateModule,ReturnsStateModule,WarrantiesStateModule],providers: [ReceiptDispositionRequestsService,StaffApprovalRequestsService,RbacApprovalRequestsService,StockCountApprovalRequestsService,PurchaseApprovalRequestsService,PurchaseApprovalService,ProductApprovalRequestsService,DiscountExceptionService,ReturnsApprovalService,AfterSalesExceptionsService],
  controllers:[PurchaseApprovalController,LargePurchaseApprovalController,DiscountExceptionController,ReturnsApprovalController,AfterSalesExceptionsController],exports: [ReceiptDispositionRequestsService,StaffApprovalRequestsService,RbacApprovalRequestsService,StockCountApprovalRequestsService,PurchaseApprovalRequestsService,ProductApprovalRequestsService,DiscountExceptionService,ReturnsApprovalService,AfterSalesExceptionsService]})
export class ApprovalsModule {}
