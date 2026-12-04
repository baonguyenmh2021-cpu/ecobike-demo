import {BadRequestException,Body,Controller,ForbiddenException,Get,Headers,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';import {SessionService} from '../auth/session.service';import {purchaseId} from '../procurement/procurement.service';import {StockCountsService} from './stock-counts.service';import {ConfirmCountCostDto} from './stock-counts.dto';
type Request={auth:{user:{id:string};sessionScope:string}};
@Controller('stock-count-costs') @UseGuards(SessionGuard)
export class StockCountCostController {
 constructor(private readonly counts:StockCountsService,private readonly sessions:SessionService){}
 private check(r:Request,q:Record<string,unknown>){if(r.auth.sessionScope!=='FULL')throw new ForbiddenException('Cần phiên đầy đủ.');if(Object.keys(q).length)throw new BadRequestException('Tham số không hợp lệ.');}
 @Get() list(@Req() r:Request,@Query() q:Record<string,string>){if(r.auth.sessionScope!=='FULL')throw new ForbiddenException();if(Object.keys(q).some(k=>k!=='page')||typeof(q.page??'1')!=='string'||!/^[1-9]\d{0,5}$/.test(q.page??'1'))throw new BadRequestException('Trang không hợp lệ.');return this.counts.costList(r.auth.user.id,Number(q.page??1));}
 @Get(':id') detail(@Req() r:Request,@Param('id') id:string,@Query() q:Record<string,unknown>){this.check(r,q);return this.counts.costDetail(r.auth.user.id,purchaseId(id));}
 @Post(':id/confirm') confirm(@Req() r:Request,@Param('id') id:string,@Body() input:ConfirmCountCostDto,@Query() q:Record<string,unknown>,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){this.check(r,q);this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.counts.confirmCost(r.auth.user.id,purchaseId(id),input,key);}
}
