import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { CartsModule } from '../carts/carts.module';
import { PromotionsController } from './promotions.controller';
import { PromotionsService } from './promotions.service';
import { PromotionQuoteController } from './promotion-quote.controller';
import { PromotionQuoteService } from './promotion-quote.service';

@Module({
  imports: [DatabaseModule, AuthModule, CartsModule],
  controllers: [PromotionsController, PromotionQuoteController],
  providers: [PromotionsService, PromotionQuoteService],
  exports: [PromotionsService, PromotionQuoteService],
})
export class PromotionsModule {}
