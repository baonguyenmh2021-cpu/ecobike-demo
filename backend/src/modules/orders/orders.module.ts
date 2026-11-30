import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { CartsModule } from '../carts/carts.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({ imports: [DatabaseModule, CartsModule], controllers: [OrdersController],
  providers: [OrdersService] })
export class OrdersModule {}
