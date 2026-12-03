import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { purchaseId } from '../procurement/procurement.service';
import { GoodsReceiptsService } from './goods-receipts.service';
import { CreateReceiptDto,ResolveReceiptQcDto } from './goods-receipts.dto';
function page(q:Record<string,string>){if(Object.keys(q).some(k=>k!=='page')||typeof(q.page??'1')!=='string'||!/^[1-9]\d{0,5}$/.test(q.page??'1'))throw new BadRequestException('Trang không hợp lệ.');return Number(q.page??1);}
@Controller()
@UseGuards(SessionGuard,PermissionGuard)
@Permissions('UC27')
export class GoodsReceiptsController {
  constructor(private readonly receipts:GoodsReceiptsService,private readonly sessions:SessionService){}
  @Get('purchase-orders/:id/receipts') inspect(@Param('id') id:string,@Query() q:Record<string,string>){return this.receipts.inspect(purchaseId(id),page(q));}
  @Get('goods-receipts/:id') detail(@Param('id') id:string,@Query() q:Record<string,string>){return this.receipts.detail(purchaseId(id),page(q));}
  @Get('goods-receipts/:id/items/:itemId/units') units(@Param('id') id:string,@Param('itemId') itemId:string,@Query() q:Record<string,string>){return this.receipts.units(purchaseId(id),purchaseId(itemId),page(q));}
  @Post('goods-receipts/:id/qc') qc(@Param('id') id:string,@Body() body:ResolveReceiptQcDto,@Req() req:{auth:{user:{id:string}}},@Headers('cookie') cookie:string|undefined,
    @Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.receipts.resolveQc(purchaseId(id),body,key,req.auth.user.id);
  }
  @Post('goods-receipts') create(@Body() body:CreateReceiptDto,@Req() req:{auth:{user:{id:string}}},@Headers('cookie') cookie:string|undefined,
    @Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.receipts.create(body,key,req.auth.user.id);
  }
}
