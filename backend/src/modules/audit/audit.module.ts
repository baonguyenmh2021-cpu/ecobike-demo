import {Module} from '@nestjs/common';
import {AuthModule} from '../auth/auth.module';
import {UsersModule} from '../users/users.module';
import {DatabaseModule} from '../../database/database.module';
import {AuditService} from './audit.service';
import {AuditController} from './audit.controller';
@Module({imports:[AuthModule,UsersModule,DatabaseModule],controllers:[AuditController],providers:[AuditService]})
export class AuditModule {}
