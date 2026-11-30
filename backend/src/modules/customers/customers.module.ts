import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuthModule } from '../auth/auth.module';
import { CustomersController } from './customers.controller';
import { CustomerProfileService } from './customer-profile.service';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [CustomersController],
  providers: [CustomerProfileService],
})
export class CustomersModule {}
