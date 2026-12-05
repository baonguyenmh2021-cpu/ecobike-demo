import {Module} from '@nestjs/common';
import {AuthModule} from '../auth/auth.module';
import {UsersModule} from '../users/users.module';
import {DatabaseModule} from '../../database/database.module';
import {RbacReviewService} from './rbac-review.service';
import {RbacReviewController} from './rbac-review.controller';
@Module({imports:[AuthModule,UsersModule,DatabaseModule],providers:[RbacReviewService],controllers:[RbacReviewController]})
export class RbacReviewModule {}
