import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';

@Module({ imports: [DatabaseModule, AuthModule],
  controllers: [InvoicesController], providers: [InvoicesService] })
export class InvoicesModule {}
