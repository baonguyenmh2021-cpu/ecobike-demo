import { Module } from '@nestjs/common';
import { PurchaseOrderApprovalStateService } from './purchase-order-approval-state.service';
@Module({providers: [PurchaseOrderApprovalStateService], exports: [PurchaseOrderApprovalStateService]})
export class ProcurementStateModule {}
