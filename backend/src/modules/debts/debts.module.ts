import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { DebtsController } from './debts.controller';
import { DebtsService } from './debts.service';
import { DebtSourceService } from './debt-source.service';
import { ReceiptDebtService } from './receipt-debt.service';
import { ReceiptDebtController } from './receipt-debt.controller';

@Module({ imports: [DatabaseModule, AuthModule], controllers: [DebtsController,ReceiptDebtController], providers: [DebtsService,DebtSourceService,ReceiptDebtService], exports:[ReceiptDebtService] })
export class DebtsModule {}
