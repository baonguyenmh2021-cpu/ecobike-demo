import {Module} from '@nestjs/common';
import {AuthModule} from '../auth/auth.module';
import {UsersModule} from '../users/users.module';
import {DatabaseModule} from '../../database/database.module';
import {RbacReviewService} from './rbac-review.service';
import {RbacReviewController} from './rbac-review.controller';
import {ApprovalsModule} from '../approvals/approvals.module';
import {RbacChangeService} from './rbac-change.service';
import {RbacChangeController,RbacCompatibilityController,RbacDecisionController} from './rbac-change.controller';
@Module({imports:[AuthModule,UsersModule,DatabaseModule,ApprovalsModule],providers:[RbacReviewService,RbacChangeService],controllers:[RbacReviewController,RbacChangeController,RbacDecisionController,RbacCompatibilityController]})
export class RbacReviewModule {}
