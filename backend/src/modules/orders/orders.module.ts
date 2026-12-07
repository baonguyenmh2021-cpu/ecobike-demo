import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { CartsModule } from '../carts/carts.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { OrderTrackingService } from './order-tracking.service';
import { AuthModule } from '../auth/auth.module';
import { OrderHistoryController } from './order-history.controller';
import { OrderCancellationService } from './order-cancellation.service';
import { StaffOrdersController } from './staff-orders.controller';
import { StaffOrdersService } from './staff-orders.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { PosStateModule } from './pos-state.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PaymentsModule } from '../payments/payments.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { WarrantyPoliciesModule } from '../warranties/warranty-policies.module';
import { PosController } from './pos.controller';
import { PosOrdersService } from './pos-orders.service';

@Module({
  imports: [
    DatabaseModule,
    CartsModule,
    AuthModule,
    NotificationsModule,
    PromotionsModule,
    PosStateModule,
    InventoryModule,
    PaymentsModule,
    InvoicesModule,
    WarrantyPoliciesModule,
  ],
  controllers: [OrdersController, OrderHistoryController, StaffOrdersController, PosController],
  providers: [OrdersService, OrderTrackingService, OrderCancellationService, StaffOrdersService, PosOrdersService],
  exports: [OrderTrackingService],
})
export class OrdersModule {}
