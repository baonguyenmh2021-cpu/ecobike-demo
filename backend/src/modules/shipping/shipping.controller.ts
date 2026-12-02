import {BadRequestException,Body,Controller,Get,Headers,Param,Patch,Post,Query,Req,UnauthorizedException,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {PermissionGuard} from '../auth/permission.guard';
import {Permissions} from '../auth/permissions.decorator';
import {SessionService} from '../auth/session.service';
import {ShippingService} from './shipping.service';
import {CreateShipmentDto,ShipmentEventDto} from './shipping.dto';
@Controller('shipments')
@UseGuards(SessionGuard,PermissionGuard)
@Permissions('UC32')
export class ShippingController {
  constructor(private readonly shipping:ShippingService,private readonly sessions:SessionService){}
  @Get() list(@Query() q:Record<string,string|undefined>){
    if(Object.keys(q).some(k=>!['page','status'].includes(k)) || Object.values(q).some(v=>typeof v!=='string') || (q.page!==undefined&&!/^[1-9]\d{0,5}$/.test(q.page)) || (q.status!==undefined&&!['PENDING','HANDED_OVER','PARTIALLY_DELIVERED','DELIVERED','FAILED'].includes(q.status))) throw new BadRequestException('Bộ lọc vận chuyển không hợp lệ.');
    return this.shipping.list(Number(q.page??1),q.status??null);
  }
  @Post() create(@Body() body:CreateShipmentDto,@Req() req:{auth:{user:{id:string}}},@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key:string|undefined){
    this.csrf(cookie,csrf);return this.shipping.create(body,key??'',req.auth.user.id);
  }
  @Patch(':id') event(@Param('id') id:string,@Body() body:ShipmentEventDto,@Req() req:{auth:{user:{id:string}}},@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key:string|undefined){
    if(!/^[1-9]\d{0,18}$/.test(id)||BigInt(id)>9223372036854775807n)throw new BadRequestException('ID vận đơn không hợp lệ.');
    this.csrf(cookie,csrf);return this.shipping.event(id,body,key??'',req.auth.user.id);
  }
  private csrf(cookie:string|undefined,csrf:string|undefined){const token=this.sessions.tokenFromCookie(cookie);if(!token)throw new UnauthorizedException();this.sessions.requireCsrf(token,csrf);}
}
