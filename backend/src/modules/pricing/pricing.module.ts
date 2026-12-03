import {WarrantyPoliciesModule} from '../warranties/warranty-policies.module';
import {Module} from '@nestjs/common';import {DatabaseModule} from '../../database/database.module';import {AuthModule} from '../auth/auth.module';import {ProductsModule} from '../products/products.module';import {ApprovalsModule} from '../approvals/approvals.module';import {PricingService} from './pricing.service';import {PricingController} from './pricing.controller';import {PricingWorker} from './pricing-worker.service';
@Module({imports:[WarrantyPoliciesModule,DatabaseModule,AuthModule,ProductsModule,ApprovalsModule],providers:[PricingService,PricingWorker],controllers:[PricingController]})
export class PricingModule {}
