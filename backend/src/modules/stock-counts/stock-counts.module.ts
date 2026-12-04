import {StockCountOwnerController} from './stock-count-owner.controller';
import {Module} from '@nestjs/common';
import {DatabaseModule} from '../../database/database.module';import {AuthModule} from '../auth/auth.module';import {InventoryModule} from '../inventory/inventory.module';import {ApprovalsModule} from '../approvals/approvals.module';
import {StockCountsController} from './stock-counts.controller';import {StockCountsService} from './stock-counts.service';
@Module({imports:[DatabaseModule,AuthModule,InventoryModule,ApprovalsModule],controllers:[StockCountsController,StockCountOwnerController],providers:[StockCountsService]})
export class StockCountsModule {}
