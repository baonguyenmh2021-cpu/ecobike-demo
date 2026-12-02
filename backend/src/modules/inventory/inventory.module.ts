import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryController } from './inventory.controller';
import { InventoryIssueService } from './inventory-issue.service';
import { InventoryAlertsController } from './inventory-alerts.controller';
import { InventoryAlertsService } from './inventory-alerts.service';

@Module({ imports: [DatabaseModule, AuthModule], controllers: [InventoryController, InventoryAlertsController],
  providers: [InventoryIssueService, InventoryAlertsService] })
export class InventoryModule {}
