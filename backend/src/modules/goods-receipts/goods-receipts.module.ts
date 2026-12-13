import {ReceiptDispositionController} from './receipt-disposition.controller';
import {ReceiptDispositionService} from './receipt-disposition.service';
import {ApprovalsModule} from '../approvals/approvals.module';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryModule } from '../inventory/inventory.module';
import { GoodsReceiptsController } from './goods-receipts.controller';
import { GoodsReceiptsService } from './goods-receipts.service';
import { ProcurementStateModule } from '../procurement/procurement-state.module';
@Module({imports:[ApprovalsModule,DatabaseModule,AuthModule,InventoryModule,ProcurementStateModule],controllers:[ReceiptDispositionController,GoodsReceiptsController],providers:[ReceiptDispositionService,GoodsReceiptsService]})
export class GoodsReceiptsModule {}
