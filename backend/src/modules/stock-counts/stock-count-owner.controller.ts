import {BadRequestException,Body,Controller,ForbiddenException,Get,Headers,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';import {SessionService} from '../auth/session.service';import {purchaseId} from '../procurement/procurement.service';
import {StockCountsService} from './stock-counts.service';import {ApplyCountDto,CountDecisionDto} from './stock-counts.dto';
type Request={auth:{user:{id:string};sessionScope:string}};
@Controller('stock-count-approvals') @UseGuards(SessionGuard)
export class StockCountOwnerController {
 constructor(private readonly counts:StockCountsService,private readonly sessions:SessionService){}
 private full(r:Request){if(r.auth.sessionScope!=='FULL')throw new ForbiddenException('Cần phiên đầy đủ để duyệt kiểm kê.');}
 private empty(q:Record<string,unknown>){if(Object.keys(q).length)throw new BadRequestException('Tham số không hợp lệ.');}
 @Get('access') access(@Req() r:Request,@Query() q:Record<string,unknown>){this.empty(q);return r.auth.sessionScope==='FULL'?this.counts.ownerAccess(r.auth.user.id):{canDecide:false,canConfirmCost:false};}
 @Get() list(@Req() r:Request,@Query() q:Record<string,string>){this.full(r);const{status='SUBMITTED',page='1'}=q;if(Object.keys(q).some(k=>!['status','page'].includes(k))||typeof status!=='string'||!['','SUBMITTED','APPROVED','REJECTED'].includes(status)||typeof page!=='string'||!/^[1-9]\d{0,5}$/.test(page))throw new BadRequestException('Bộ lọc không hợp lệ.');return this.counts.ownerList(r.auth.user.id,status,Number(page));}
 @Get(':id') detail(@Req() r:Request,@Param('id') id:string,@Query() q:Record<string,unknown>){this.full(r);this.empty(q);return this.counts.ownerDetail(r.auth.user.id,purchaseId(id));}
 @Post(':id/decision') decide(@Req() r:Request,@Param('id') id:string,@Body() input:CountDecisionDto,@Query() q:Record<string,unknown>,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
  this.full(r);this.empty(q);this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.counts.decide(r.auth.user.id,purchaseId(id),input,key);
 }
 @Post(':id/approve-and-apply') approveAndApply(@Req() r:Request,@Param('id') id:string,@Body() input:ApplyCountDto,@Query() q:Record<string,unknown>,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
  this.full(r);this.empty(q);this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.counts.apply(r.auth.user.id,purchaseId(id),input,key,true);
 }
 @Post(':id/apply') apply(@Req() r:Request,@Param('id') id:string,@Body() input:ApplyCountDto,@Query() q:Record<string,unknown>,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
  this.full(r);this.empty(q);this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.counts.apply(r.auth.user.id,purchaseId(id),input,key);
 }
}
