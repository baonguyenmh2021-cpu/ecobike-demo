import {BadRequestException,Body,Controller,Get,Header,Headers,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {SessionService} from '../auth/session.service';
import {CartTransferDto} from './dto/cart-transfer.dto';
import {CartTransferService} from './cart-transfer.service';
type Request={auth:{user:{id:string}}};
@Controller('carts/guest-transfer') @UseGuards(SessionGuard)
export class CartTransferController {
  constructor(private readonly service:CartTransferService,private readonly sessions:SessionService){}
  @Get() @Header('Cache-Control','private, no-store')
  preview(@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Query() q:Record<string,unknown>){if(Object.keys(q).length)throw new BadRequestException();return this.service.preview(req.auth.user.id,this.sessions.tokenFromCookie(cookie),cookie);}
  @Post() @Header('Cache-Control','private, no-store')
  transfer(@Body() body:CartTransferDto,@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.service.transfer(body,key,req.auth.user.id,token,cookie);
  }
}
