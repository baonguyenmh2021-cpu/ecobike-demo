import {BadRequestException,Body,Controller,Get,Header,Headers,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {SessionService} from '../auth/session.service';
import {purchaseId} from '../procurement/procurement.service';
import {ReceiptDispositionService} from './receipt-disposition.service';
import {ProposeReceiptDispositionDto,DecideReceiptDispositionDto,ExecuteReceiptDispositionDto,SupersedeReceiptDispositionDto} from './receipt-disposition.dto';
type Request={auth:{user:{id:string}}};
@Controller('receipt-dispositions')
@UseGuards(SessionGuard)
export class ReceiptDispositionController {
  constructor(private readonly service:ReceiptDispositionService,private readonly sessions:SessionService){}
  @Get() @Header('Cache-Control','private, no-store') queue(@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Query() q:Record<string,string>){
    if(Object.keys(q).some(k=>k!=='page')||typeof(q.page??'1')!=='string'||!/^[1-9]\d{0,5}$/.test(q.page??'1'))throw new BadRequestException();return this.service.queue(req.auth.user.id,this.sessions.tokenFromCookie(cookie),Number(q.page??1));
  }
  @Get('access') @Header('Cache-Control','private, no-store') access(@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Query() q:Record<string,string>){if(Object.keys(q).length)throw new BadRequestException();return this.service.access(req.auth.user.id,this.sessions.tokenFromCookie(cookie));}
  @Get(':receiptId/items/:itemId') @Header('Cache-Control','private, no-store') inspect(@Param('receiptId') receipt:string,@Param('itemId') item:string,@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Query() q:Record<string,string>){
    if(Object.keys(q).length)throw new BadRequestException();return this.service.inspect(purchaseId(receipt),purchaseId(item),req.auth.user.id,this.sessions.tokenFromCookie(cookie));
  }
  @Post(':receiptId/proposals') @Header('Cache-Control','private, no-store') propose(@Param('receiptId') receipt:string,@Body() body:ProposeReceiptDispositionDto,@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.service.propose(purchaseId(receipt),body,key,req.auth.user.id,token);
  }
  @Post(':receiptId/proposals/:id/decision') @Header('Cache-Control','private, no-store') decide(@Param('receiptId') receipt:string,@Param('id') id:string,@Body() body:DecideReceiptDispositionDto,@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.service.decide(purchaseId(receipt),purchaseId(id),body,key,req.auth.user.id,token);
  }
  @Post(':receiptId/proposals/:id/execute') @Header('Cache-Control','private, no-store') execute(@Param('receiptId') receipt:string,@Param('id') id:string,@Body() body:ExecuteReceiptDispositionDto,@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.service.execute(purchaseId(receipt),purchaseId(id),body,key,req.auth.user.id,token);
  }
  @Post(':receiptId/proposals/:id/supersede') @Header('Cache-Control','private, no-store') supersede(@Param('receiptId') receipt:string,@Param('id') id:string,@Body() body:SupersedeReceiptDispositionDto,@Req() req:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.service.supersede(purchaseId(receipt),purchaseId(id),body,key,req.auth.user.id,token);
  }
}
