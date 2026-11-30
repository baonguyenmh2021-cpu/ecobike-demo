import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { OrdersModule } from '../orders/orders.module';
import { FeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';

@Module({ imports: [DatabaseModule, AuthModule, OrdersModule],
  controllers: [FeedbackController], providers: [FeedbackService] })
export class FeedbackModule {}
