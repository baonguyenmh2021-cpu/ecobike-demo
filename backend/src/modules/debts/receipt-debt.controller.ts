import { BadRequestException,Body,Controller,Get,Headers,Param,Post,Query,Req,UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { purchaseId } from '../procurement/procurement.service';
import { ReceiptDebtDto } from './dto/receipt-debt.dto';
import { ReceiptDebtService } from './receipt-debt.service';
@Controller('goods-receipts')
@UseGuards(SessionGuard,PermissionGuard)
@Permissions('UC40')
export class ReceiptDebtController {
  constructor(private readonly debts:ReceiptDebtService,private readonly sessions:SessionService){}
  @Get(':id/supplier-debt') read(@Param('id') id:string,@Query() query:Record<string,unknown>,@Req() req:{auth:{user:{id:string}}}){
    if(Object.keys(query).length)throw new BadRequestException('Tham số không hợp lệ.');return this.debts.read(purchaseId(id),req.auth.user.id);
  }
  @Post(':id/supplier-debt') confirm(@Param('id') id:string,@Body() body:ReceiptDebtDto,@Req() req:{auth:{user:{id:string}}},
    @Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.debts.confirm(purchaseId(id),body,key,req.auth.user.id);
  }
}
