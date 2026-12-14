import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { CartsController } from './carts.controller';
import { CartsService } from './carts.service';
import {CartTransferService} from './cart-transfer.service';
import {CartTransferController} from './cart-transfer.controller';

@Module({ imports: [DatabaseModule, AuthModule], controllers: [CartsController,CartTransferController],
  providers: [CartsService,CartTransferService], exports: [CartsService] })
export class CartsModule {}
