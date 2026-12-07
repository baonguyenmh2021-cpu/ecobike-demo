import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { AccountingInvoicesController } from './accounting-invoices.controller';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [InvoicesController, AccountingInvoicesController],
  providers: [InvoicesService],
  exports: [InvoicesService],
})
export class InvoicesModule {}
