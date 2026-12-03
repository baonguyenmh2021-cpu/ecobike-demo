import { Module } from '@nestjs/common';
import { PurchaseOrderApprovalStateService } from './purchase-order-approval-state.service';
import { PurchaseOrderReceiptStateService } from './purchase-order-receipt-state.service';
@Module({providers: [PurchaseOrderApprovalStateService,PurchaseOrderReceiptStateService], exports: [PurchaseOrderApprovalStateService,PurchaseOrderReceiptStateService]})
export class ProcurementStateModule {}
