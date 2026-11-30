import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { OrdersModule } from '../orders/orders.module';
import { FeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';
import { StaffFeedbackController } from './staff-feedback.controller';
import { StaffFeedbackService } from './staff-feedback.service';

@Module({ imports: [DatabaseModule, AuthModule, OrdersModule],
  controllers: [FeedbackController, StaffFeedbackController],
  providers: [FeedbackService, StaffFeedbackService] })
export class FeedbackModule {}
