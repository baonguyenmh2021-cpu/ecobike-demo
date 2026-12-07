import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryModule } from '../inventory/inventory.module';
import { OrdersModule } from '../orders/orders.module';
import { ReturnsStateModule } from './returns-state.module';
import { ReturnsController, StaffReturnsController } from './returns.controller';
import { ReturnsService } from './returns.service';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    InventoryModule,
    OrdersModule,
    ReturnsStateModule,
  ],
  controllers: [ReturnsController, StaffReturnsController],
  providers: [ReturnsService],
  exports: [ReturnsStateModule],
})
export class ReturnsModule {}
