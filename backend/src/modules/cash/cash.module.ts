import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../../database/database.module';
import { CashController } from './cash.controller';
import { CashService } from './cash.service';

@Module({imports:[AuthModule,DatabaseModule],controllers:[CashController],providers:[CashService]})
export class CashModule {}
