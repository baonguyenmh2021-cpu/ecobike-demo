import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { PurchaseBudgetService } from './purchase-budget.service';
import { PurchaseBudgetController } from './purchase-budget.controller';
@Module({imports:[DatabaseModule,AuthModule],providers:[PurchaseBudgetService],controllers:[PurchaseBudgetController],exports:[PurchaseBudgetService]})
export class PurchaseBudgetModule {}
