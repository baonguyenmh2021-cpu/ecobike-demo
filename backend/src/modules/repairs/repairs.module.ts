import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryModule } from '../inventory/inventory.module';
import { WarrantiesStateModule } from '../warranties/warranties-state.module';
import { RepairsController } from './repairs.controller';
import { RepairsPolicyService } from './repairs-policy.service';
import { RepairsService } from './repairs.service';

@Module({
  imports: [DatabaseModule, AuthModule, WarrantiesStateModule, InventoryModule],
  controllers: [RepairsController],
  providers: [RepairsPolicyService, RepairsService],
  exports: [RepairsService],
})
export class RepairsModule {}
