import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { PurchaseApprovalService } from './purchase-approval.service';
import { PurchaseDecisionDto } from './purchase-approval.dto';
function id(value:string){if(!/^[1-9]\d{0,18}$/.test(value)||BigInt(value)>9223372036854775807n)throw new BadRequestException('ID không hợp lệ.');return value;}
@Controller('purchase-approvals')
@UseGuards(SessionGuard,PermissionGuard)
@Permissions('UC50')
export class PurchaseApprovalController {
  protected readonly scope:'UC50'|'UC58'='UC50';
  constructor(private readonly approvals:PurchaseApprovalService,private readonly sessions:SessionService){}
  @Get() list(@Query() q:Record<string,string>){const{page='1',status='SUBMITTED'}=q;
    if(Object.keys(q).some(key=>!['page','status'].includes(key))||typeof page!=='string'||!/^[1-9]\d{0,5}$/.test(page)||!['','SUBMITTED','APPROVED','REJECTED'].includes(status))throw new BadRequestException('Bộ lọc không hợp lệ.');
    return this.approvals.list(Number(page),status,this.scope);
  }
  @Get(':id') detail(@Param('id') value:string,@Req() request:{auth:{user:{id:string}}}){return this.approvals.detail(id(value),request.auth.user.id,this.scope);}
  @Post(':id/decision') decide(@Param('id') value:string,@Body() body:PurchaseDecisionDto,@Req() request:{auth:{user:{id:string}}},
    @Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);
    return this.approvals.decide(id(value),body,key,request.auth.user.id,this.scope);
  }
}
@Controller('large-purchase-approvals') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC58')
export class LargePurchaseApprovalController extends PurchaseApprovalController {
  protected override readonly scope='UC58' as const;
  constructor(approvals:PurchaseApprovalService,sessions:SessionService){super(approvals,sessions);}
}
