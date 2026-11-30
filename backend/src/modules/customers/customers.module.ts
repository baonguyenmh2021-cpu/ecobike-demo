import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { CustomersController } from './customers.controller';
import { CustomerProfileService } from './customer-profile.service';
import { StaffCustomersController } from './staff-customers.controller';
import { StaffCustomersService } from './staff-customers.service';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [CustomersController, StaffCustomersController],
  providers: [CustomerProfileService, StaffCustomersService],
})
export class CustomersModule {}
