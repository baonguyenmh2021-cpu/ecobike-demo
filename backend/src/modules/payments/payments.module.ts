import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { CashModule } from '../cash/cash.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PaymentsPosService } from './payments-pos.service';
import { RefundsController } from './refunds.controller';
import { RefundsService } from './refunds.service';

@Module({
  imports: [DatabaseModule, AuthModule, CashModule],
  controllers: [PaymentsController, RefundsController],
  providers: [PaymentsService, PaymentsPosService, RefundsService],
  exports: [PaymentsPosService],
})
export class PaymentsModule {}
