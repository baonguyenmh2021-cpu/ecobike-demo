import {Module} from '@nestjs/common';
import {DatabaseModule} from '../../database/database.module';
import {AuthModule} from '../auth/auth.module';
import {WarrantyPoliciesModule} from '../warranties/warranty-policies.module';
import {ShippingController} from './shipping.controller';
import {ShippingService} from './shipping.service';
@Module({imports:[DatabaseModule,AuthModule,WarrantyPoliciesModule],controllers:[ShippingController],providers:[ShippingService]})
export class ShippingModule {}
