import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { WarrantiesPolicyService } from './warranties-policy.service';

@Module({
  imports: [DatabaseModule],
  providers: [WarrantiesPolicyService],
  exports: [WarrantiesPolicyService],
})
export class WarrantiesStateModule {}
