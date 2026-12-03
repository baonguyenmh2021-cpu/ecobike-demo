import {Module} from '@nestjs/common';
import {WarrantyPoliciesService} from './warranty-policies.service';
@Module({providers:[WarrantyPoliciesService],exports:[WarrantyPoliciesService]})
export class WarrantyPoliciesModule {}
