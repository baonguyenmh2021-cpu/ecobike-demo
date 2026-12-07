import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { PosDraftsService } from './pos-drafts.service';

@Module({
  imports: [DatabaseModule, PromotionsModule],
  providers: [PosDraftsService],
  exports: [PosDraftsService],
})
export class PosStateModule {}
