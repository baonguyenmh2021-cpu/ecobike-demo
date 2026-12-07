import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { WarrantiesStateModule } from './warranties-state.module';
import { WarrantyPoliciesModule } from './warranty-policies.module';
import {
  StaffWarrantyRequestsController,
  WarrantiesController,
  WarrantyRequestsController,
} from './warranties.controller';
import { WarrantiesService } from './warranties.service';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    WarrantyPoliciesModule,
    WarrantiesStateModule,
  ],
  controllers: [
    WarrantiesController,
    WarrantyRequestsController,
    StaffWarrantyRequestsController,
  ],
  providers: [WarrantiesService],
  exports: [WarrantiesStateModule, WarrantyPoliciesModule],
})
export class WarrantiesModule {}
