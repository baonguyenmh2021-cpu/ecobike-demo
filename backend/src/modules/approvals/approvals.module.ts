import { Module } from '@nestjs/common';
import { PurchaseApprovalRequestsService } from './purchase-approval-requests.service';
@Module({providers: [PurchaseApprovalRequestsService], exports: [PurchaseApprovalRequestsService]})
export class ApprovalsModule {}
