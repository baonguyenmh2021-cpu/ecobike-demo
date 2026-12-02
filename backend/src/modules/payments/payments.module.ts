import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { RefundsController } from './refunds.controller';
import { RefundsService } from './refunds.service';

@Module({ imports: [DatabaseModule, AuthModule],
  controllers: [PaymentsController, RefundsController],
  providers: [PaymentsService, RefundsService] })
export class PaymentsModule {}
