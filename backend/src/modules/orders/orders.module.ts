import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { CartsModule } from '../carts/carts.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { OrderTrackingService } from './order-tracking.service';
import { AuthModule } from '../auth/auth.module';

@Module({ imports: [DatabaseModule, CartsModule, AuthModule], controllers: [OrdersController],
  providers: [OrdersService, OrderTrackingService] })
export class OrdersModule {}
