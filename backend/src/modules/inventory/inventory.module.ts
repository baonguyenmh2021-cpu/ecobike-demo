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

@Module({ imports: [DatabaseModule, AuthModule, NotificationsModule], controllers: [InventoryController, InventoryAlertsController],
  providers: [InventoryStockCountService,InventoryCountSnapshotService, InventoryIssueService, InventoryAlertsService, InventoryAlertWorker, InventoryReceiptService], exports:[InventoryReceiptService,InventoryCountSnapshotService,InventoryStockCountService] })
export class InventoryModule {}
