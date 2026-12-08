import {InventoryStockCountService} from './inventory-stock-count.service';
import {InventoryCountSnapshotService} from './inventory-count-snapshot.service';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryController } from './inventory.controller';
import { InventoryIssueService } from './inventory-issue.service';
import { InventoryAlertsController } from './inventory-alerts.controller';
import { InventoryAlertsService } from './inventory-alerts.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { InventoryAlertWorker } from './inventory-alert-worker.service';
import { InventoryReceiptService } from './inventory-receipt.service';
import { InventoryPosIssueService } from './inventory-pos-issue.service';
import { InventoryReturnService } from './inventory-return.service';
import { InventoryRepairService } from './inventory-repair.service';

@Module({ imports: [DatabaseModule, AuthModule, NotificationsModule], controllers: [InventoryController, InventoryAlertsController],
  providers: [InventoryStockCountService,InventoryCountSnapshotService, InventoryIssueService, InventoryAlertsService, InventoryAlertWorker, InventoryReceiptService, InventoryPosIssueService, InventoryReturnService, InventoryRepairService], exports:[InventoryReceiptService,InventoryCountSnapshotService,InventoryStockCountService,InventoryPosIssueService,InventoryReturnService,InventoryRepairService] })
export class InventoryModule {}
