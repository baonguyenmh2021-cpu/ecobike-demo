import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { CreatePurchaseOrderDto, EditDraftPurchaseOrderDto, SubmitPurchaseOrderDto,CancelApprovedPurchaseOrderDto,CancelDraftPurchaseOrderDto,RecordSupplierSendDto } from './procurement.dto';
import { ProcurementService, purchaseId } from './procurement.service';

@Controller('purchase-orders')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC31')
export class ProcurementController {
  constructor(private readonly procurement: ProcurementService, private readonly sessions: SessionService) {}
  @Get('options')
  options(@Query() q: Record<string, string>) {
    if (Object.keys(q).some(key => !['productQuery', 'supplierQuery'].includes(key)) ||
      Object.values(q).some(value => typeof value !== 'string' || value.length > 100)) throw new BadRequestException('Từ khóa không hợp lệ.');
    return this.procurement.options(q.productQuery?.trim() ?? '', q.supplierQuery?.trim() ?? '');
  }
  @Get()
  list(@Query() q: Record<string, string>) {
    const {page = '1', status = ''} = q;
    if (Object.keys(q).some(key => !['page', 'status'].includes(key)) || typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page) ||
      !['', 'DRAFT', 'SUBMITTED', 'APPROVED', 'SENT', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'REJECTED', 'CANCELED'].includes(status)) throw new BadRequestException('Bộ lọc không hợp lệ.');
    return this.procurement.list(Number(page), status);
  }
  @Get(':id') detail(@Param('id') id: string) { return this.procurement.detail(purchaseId(id)); }
  @Post()
  create(@Body() body: CreatePurchaseOrderDto, @Req() request: {auth: {user: {id: string}}},
    @Headers('cookie') cookie: string | undefined, @Headers('x-csrf-token') csrf: string | undefined, @Headers('idempotency-key') key = '') {
    this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie), csrf);
    return this.procurement.create(body, key, request.auth.user.id);
  }
  @Post(':id/submit')
  submit(@Param('id') id: string, @Body() body: SubmitPurchaseOrderDto, @Req() request: {auth: {user: {id: string}}},
    @Headers('cookie') cookie: string | undefined, @Headers('x-csrf-token') csrf: string | undefined, @Headers('idempotency-key') key = '') {
    this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie), csrf);
    return this.procurement.submit(purchaseId(id), body.expectedVersion, key, request.auth.user.id);
  }
  @Patch(':id/draft')
  editDraft(@Param('id') id: string, @Body() body: EditDraftPurchaseOrderDto,
    @Req() request: {auth: {user: {id: string}}}, @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined, @Headers('idempotency-key') key = '') {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.procurement.editDraft(purchaseId(id), body, key, request.auth.user.id, token);
  }
  @Post(':id/cancel-approved')
  cancel(@Param('id') id:string,@Body() body:CancelApprovedPurchaseOrderDto,@Req() request:{auth:{user:{id:string}}},
    @Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);
    return this.procurement.cancelApproved(purchaseId(id),body.expectedVersion,body.reason,key,request.auth.user.id);
  }
  @Post(':id/cancel-draft')
  cancelDraft(@Param('id') id: string, @Body() body: CancelDraftPurchaseOrderDto,
    @Req() request: {auth: {user: {id: string}}}, @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined, @Headers('idempotency-key') key = '') {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.procurement.cancelDraft(purchaseId(id), body.expectedVersion, body.reason, key, request.auth.user.id, token);
  }
  @Post(':id/supplier-send')
  recordSend(@Param('id') id:string,@Body() body:RecordSupplierSendDto,@Req() request:{auth:{user:{id:string}}},
    @Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);
    return this.procurement.recordSupplierSend(purchaseId(id),body,key,request.auth.user.id);
  }
}
