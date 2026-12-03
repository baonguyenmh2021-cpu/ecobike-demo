import {WarrantyPoliciesModule} from '../warranties/warranty-policies.module';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import {AuthModule} from '../auth/auth.module';
import {SpecificationsModule} from '../specifications/specifications.module';
import {ProductDraftsService} from './product-drafts.service';
import {ProductDraftsController} from './product-drafts.controller';
import {ApprovalsModule} from '../approvals/approvals.module';

@Module({ imports: [WarrantyPoliciesModule,DatabaseModule,AuthModule,SpecificationsModule,ApprovalsModule], controllers: [ProductsController,ProductDraftsController], providers: [ProductsService,ProductDraftsService],exports:[ProductDraftsService] })
export class ProductsModule {}
