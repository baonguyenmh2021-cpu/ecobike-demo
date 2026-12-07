import { Module } from '@nestjs/common';
import { WarrantyPoliciesService } from './warranty-policies.service';
import { WarrantyActivationService } from './warranty-activation.service';

@Module({
  providers: [WarrantyPoliciesService, WarrantyActivationService],
  exports: [WarrantyPoliciesService, WarrantyActivationService],
})
export class WarrantyPoliciesModule {}
