import {BadRequestException,Body,Controller,Get,Headers,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';import {PermissionGuard} from '../auth/permission.guard';import {Permissions} from '../auth/permissions.decorator';import {SessionService} from '../auth/session.service';import {purchaseId} from '../procurement/procurement.service';
import {PricingService} from './pricing.service';import {ApplyPriceDto,PricingDecisionDto} from './pricing.dto';
type Request={auth:{user:{id:string}}};
@Controller('pricing/proposals') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC55')
export class PricingController {
 constructor(private readonly pricing:PricingService,private readonly sessions:SessionService){}
 @Get() list(@Req() r:Request,@Query() q:Record<string,string>){if(Object.keys(q).some(k=>!['page','status'].includes(k))||Object.values(q).some(v=>typeof v!=='string')||!/^[1-9]\d{0,5}$/.test(q.page??'1')||!['','SUBMITTED','APPROVED','REJECTED'].includes(q.status??'SUBMITTED'))throw new BadRequestException('Bộ lọc không hợp lệ.');return this.pricing.list(r.auth.user.id,q.status??'SUBMITTED',Number(q.page??1));}
 @Get(':id') detail(@Req() r:Request,@Param('id') id:string,@Query() q:Record<string,unknown>){if(Object.keys(q).length)throw new BadRequestException('Tham số không hợp lệ.');return this.pricing.detail(r.auth.user.id,purchaseId(id));}
 @Post(':id/decision') decide(@Req() r:Request,@Param('id') id:string,@Body() body:PricingDecisionDto,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.pricing.decide(r.auth.user.id,purchaseId(id),body,key);}
 @Post(':id/apply-due') apply(@Req() r:Request,@Param('id') id:string,@Body() body:ApplyPriceDto,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.pricing.apply(r.auth.user.id,purchaseId(id),body.expectedVersion,key);}
}
