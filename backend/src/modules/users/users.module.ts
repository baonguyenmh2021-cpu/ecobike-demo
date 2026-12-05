import {Module} from '@nestjs/common';
import {AuthModule} from '../auth/auth.module';
import {DatabaseModule} from '../../database/database.module';
import {UsersController} from './users.controller';
import {UsersRepository} from './users.repository';
import {UsersService} from './users.service';
import {EmployeesModule} from '../employees/employees.module';
import {NotificationsModule} from '../notifications/notifications.module';
import {StaffAccountsController} from './staff-accounts.controller';
import {StaffAccountsService} from './staff-accounts.service';
@Module({imports:[AuthModule,DatabaseModule,EmployeesModule,NotificationsModule],controllers:[UsersController,StaffAccountsController],providers:[UsersRepository,UsersService,StaffAccountsService],exports:[UsersService]})
export class UsersModule {}
