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

@Module({ imports: [DatabaseModule, CartsModule, AuthModule, NotificationsModule, PromotionsModule],
  controllers: [OrdersController, OrderHistoryController, StaffOrdersController],
  providers: [OrdersService, OrderTrackingService, OrderCancellationService,
    StaffOrdersService],
  exports: [OrderTrackingService] })
export class OrdersModule {}
