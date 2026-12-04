import {BadRequestException,Body,Controller,Get,Headers,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';import {PermissionGuard} from '../auth/permission.guard';import {Permissions} from '../auth/permissions.decorator';import {SessionService} from '../auth/session.service';import {purchaseId} from '../procurement/procurement.service';
import {StockCountsService} from './stock-counts.service';import {CountSnapshotDto,CreateCountDto,SubmitCountDto} from './stock-counts.dto';
type Request={auth:{user:{id:string}}};
@Controller('stock-counts') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC30')
export class StockCountsController {
 constructor(private readonly counts:StockCountsService,private readonly sessions:SessionService){}
 private empty(q:Record<string,unknown>){if(Object.keys(q).length)throw new BadRequestException('Tham số không hợp lệ.');}
 private write(cookie:string|undefined,csrf:string|undefined,q:Record<string,unknown>){this.empty(q);this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);}
 @Get('options') options(@Req() r:Request,@Query() q:Record<string,string>){const{q:search='',page='1'}=q;if(Object.keys(q).some(k=>!['q','page'].includes(k))||typeof search!=='string'||search.length>100||typeof page!=='string'||!/^[1-9]\d{0,5}$/.test(page))throw new BadRequestException('Bộ lọc không hợp lệ.');return this.counts.options(r.auth.user.id,search.trim(),Number(page));}
 @Get() list(@Req() r:Request,@Query() q:Record<string,string>){const{status='',page='1'}=q;if(Object.keys(q).some(k=>!['status','page'].includes(k))||typeof status!=='string'||!['','DRAFT','SUBMITTED','APPROVED','REJECTED','APPLIED'].includes(status)||typeof page!=='string'||!/^[1-9]\d{0,5}$/.test(page))throw new BadRequestException('Bộ lọc không hợp lệ.');return this.counts.list(r.auth.user.id,status,Number(page));}
 @Get(':id') detail(@Req() r:Request,@Param('id') id:string,@Query() q:Record<string,unknown>){this.empty(q);return this.counts.detail(r.auth.user.id,purchaseId(id));}
 @Post('snapshots') snapshot(@Req() r:Request,@Body() input:CountSnapshotDto,@Query() q:Record<string,unknown>,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){this.write(cookie,csrf,q);return this.counts.snapshot(r.auth.user.id,input,key);}
 @Post() create(@Req() r:Request,@Body() input:CreateCountDto,@Query() q:Record<string,unknown>,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){this.write(cookie,csrf,q);return this.counts.create(r.auth.user.id,input,key);}
 @Post(':id/submit') submit(@Req() r:Request,@Param('id') id:string,@Body() input:SubmitCountDto,@Query() q:Record<string,unknown>,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){this.write(cookie,csrf,q);return this.counts.submit(r.auth.user.id,purchaseId(id),input,key);}
}
