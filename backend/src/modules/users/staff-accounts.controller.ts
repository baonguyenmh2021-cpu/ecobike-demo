import {Body,Controller,Get,Header,Headers,Post,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {PermissionGuard} from '../auth/permission.guard';
import {Permissions} from '../auth/permissions.decorator';
import {SessionService} from '../auth/session.service';
import {StaffAccountsService} from './staff-accounts.service';
import {StaffAccountDto} from './staff-accounts.dto';
type Request={auth:{user:{id:string}}};
@Controller('admin') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC60')
export class StaffAccountsController {
 constructor(private readonly staff:StaffAccountsService,private readonly sessions:SessionService){}
 @Get('staff-account-options') @Header('Cache-Control','private, no-store') options(@Req() r:Request,@Headers('cookie') cookie:string|undefined){return this.staff.options(r.auth.user.id,this.sessions.tokenFromCookie(cookie));}
 @Post('users') @Header('Cache-Control','private, no-store') create(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Body() body:StaffAccountDto){
  const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.staff.create(r.auth.user.id,token,body,key);
 }
}
