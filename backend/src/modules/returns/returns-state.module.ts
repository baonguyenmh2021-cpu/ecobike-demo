import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { InventoryModule } from '../inventory/inventory.module';
import { ReturnsPolicyService } from './returns-policy.service';

@Module({
  imports: [DatabaseModule, InventoryModule],
  providers: [ReturnsPolicyService],
  exports: [ReturnsPolicyService],
})
export class ReturnsStateModule {}
