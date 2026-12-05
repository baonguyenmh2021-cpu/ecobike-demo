import {BadRequestException,Body,Controller,Get,Header,Headers,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {SessionService} from '../auth/session.service';
import {purchaseId} from '../procurement/procurement.service';
import {StaffAccountDto} from './staff-accounts.dto';
import {StaffActivationDto,StaffDecisionDto} from './staff-approval.dto';
import {StaffApprovalService} from './staff-approval.service';
type Request={auth:{user:{id:string}}};
@Controller('staff-account-requests') @UseGuards(SessionGuard)
export class StaffApprovalController {
 constructor(private readonly staff:StaffApprovalService,private readonly sessions:SessionService){}
 @Get('access') @Header('Cache-Control','private, no-store') access(@Req() r:Request,@Headers('cookie') cookie:string|undefined){return this.staff.access(r.auth.user.id,this.sessions.tokenFromCookie(cookie));}
 @Get() @Header('Cache-Control','private, no-store') list(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Query() q:Record<string,unknown>){if(Object.keys(q).some(k=>k!=='page')||typeof(q.page??'1')!=='string'||!/^[1-9]\d{0,5}$/.test(String(q.page??'1')))throw new BadRequestException('Trang không hợp lệ.');return this.staff.read(r.auth.user.id,this.sessions.tokenFromCookie(cookie),undefined,Number(q.page??1));}
 @Get(':id') @Header('Cache-Control','private, no-store') detail(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Param('id') id:string,@Query() q:Record<string,unknown>){if(Object.keys(q).length)throw new BadRequestException('Tham số không hợp lệ.');return this.staff.read(r.auth.user.id,this.sessions.tokenFromCookie(cookie),purchaseId(id));}
 @Post() @Header('Cache-Control','private, no-store') propose(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Body() input:StaffAccountDto){const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.staff.propose(r.auth.user.id,token,input,key);}
 @Post(':id/decision') @Header('Cache-Control','private, no-store') decide(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Param('id') id:string,@Body() input:StaffDecisionDto){const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.staff.decide(r.auth.user.id,token,purchaseId(id),input,key);}
 @Post(':id/activate') @Header('Cache-Control','private, no-store') activate(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Param('id') id:string,@Body() input:StaffActivationDto){const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.staff.activate(r.auth.user.id,token,purchaseId(id),input,key);}
}
