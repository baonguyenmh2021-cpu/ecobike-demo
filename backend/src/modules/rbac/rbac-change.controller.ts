import {BadRequestException,Body,Controller,Get,Header,Headers,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {PermissionGuard} from '../auth/permission.guard';
import {Permissions} from '../auth/permissions.decorator';
import {SessionService} from '../auth/session.service';
import {RbacChangeService} from './rbac-change.service';
import {RbacApplyDto,RbacDecisionDto,RbacProposalDto} from './rbac-change.dto';
import {purchaseId} from '../procurement/procurement.service';
type Request={auth:{user:{id:string}}};
@Controller('admin/rbac') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC61')
export class RbacChangeController {
 constructor(private readonly changes:RbacChangeService,private readonly sessions:SessionService){}
 @Get('requests') @Header('Cache-Control','private, no-store') list(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Query() q:Record<string,unknown>){
  if(Object.keys(q).some(k=>k!=='page')||typeof(q.page??'1')!=='string'||!/^[1-9]\d{0,5}$/.test(String(q.page??'1')))throw new BadRequestException('Trang không hợp lệ.');
  return this.changes.read(r.auth.user.id,this.sessions.tokenFromCookie(cookie),undefined,Number(q.page??1));
 }
 @Get('requests/:id') @Header('Cache-Control','private, no-store') detail(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Param('id') id:string,@Query() q:Record<string,unknown>){
  if(Object.keys(q).length)throw new BadRequestException('Tham số không hợp lệ.');return this.changes.read(r.auth.user.id,this.sessions.tokenFromCookie(cookie),purchaseId(id));
 }
 @Post('requests') @Header('Cache-Control','private, no-store') propose(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Body() input:RbacProposalDto){
  const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.changes.propose(r.auth.user.id,token,input,key);
 }
 @Post('apply') @Header('Cache-Control','private, no-store') apply(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Body() input:RbacApplyDto){
  const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.changes.apply(r.auth.user.id,token,input,key);
 }
}
@Controller('approvals') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC61')
export class RbacDecisionController {
 constructor(private readonly changes:RbacChangeService,private readonly sessions:SessionService){}
 @Post(':id/decision') @Header('Cache-Control','private, no-store') decide(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Param('id') id:string,@Body() input:RbacDecisionDto){
  const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.changes.decide(r.auth.user.id,token,purchaseId(id),input,key);
 }
}
@Controller('admin/role-permissions') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC61')
export class RbacCompatibilityController {
 constructor(private readonly changes:RbacChangeService,private readonly sessions:SessionService){}
 @Post() @Header('Cache-Control','private, no-store') apply(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Body() input:RbacApplyDto){
  const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.changes.apply(r.auth.user.id,token,input,key);
 }
}
