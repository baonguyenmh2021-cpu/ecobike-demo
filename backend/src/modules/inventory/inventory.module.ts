import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryController } from './inventory.controller';
import { InventoryIssueService } from './inventory-issue.service';

@Module({ imports: [DatabaseModule, AuthModule], controllers: [InventoryController],
  providers: [InventoryIssueService] })
export class InventoryModule {}
