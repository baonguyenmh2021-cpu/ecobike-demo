import {BadRequestException,Body,Controller,Get,Header,Headers,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {SessionService} from '../auth/session.service';
import {purchaseId} from './procurement.service';
import {PurchaseClosureService} from './purchase-closure.service';
import {ConfirmPurchaseClosureDto,ClosePurchaseDto} from './purchase-closure.dto';
type Request={auth:{user:{id:string}}};
@Controller('purchase-closures') @UseGuards(SessionGuard)
export class PurchaseClosureController {
  constructor(private readonly service:PurchaseClosureService,private readonly sessions:SessionService){}
  @Get() @Header('Cache-Control','private, no-store')
  queue(@Query() q:Record<string,string>,@Req() req:Request,@Headers('cookie') cookie:string|undefined){
    if(Object.keys(q).some(k=>k!=='page')||typeof(q.page??'1')!=='string'||!/^[1-9]\d{0,5}$/.test(q.page??'1'))throw new BadRequestException();return this.service.queue(Number(q.page??1),req.auth.user.id,this.sessions.tokenFromCookie(cookie));
  }
  @Get(':id') @Header('Cache-Control','private, no-store')
  read(@Param('id') id:string,@Query() q:Record<string,string>,@Req() req:Request,@Headers('cookie') cookie:string|undefined){
    if(Object.keys(q).length)throw new BadRequestException();return this.service.read(purchaseId(id),req.auth.user.id,this.sessions.tokenFromCookie(cookie));
  }
  @Post(':id/confirm') @Header('Cache-Control','private, no-store')
  confirm(@Param('id') id:string,@Body() input:ConfirmPurchaseClosureDto,@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.service.confirm(purchaseId(id),input,key,req.auth.user.id,token);
  }
  @Post(':id/close') @Header('Cache-Control','private, no-store')
  close(@Param('id') id:string,@Body() input:ClosePurchaseDto,@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    purchaseId(input.confirmationId);const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.service.close(purchaseId(id),input,key,req.auth.user.id,token);
  }
}
