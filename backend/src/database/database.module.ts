import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import databaseConfig from '../config/database.config';

import { DatabaseService } from './database.service';
import { TransactionService } from './transaction.service';

@Module({
  imports: [
    ConfigModule.forFeature(databaseConfig),
  ],

  providers: [
    DatabaseService,
    TransactionService,
  ],

  exports: [
    DatabaseService,
    TransactionService,
  ],
})
export class DatabaseModule { }