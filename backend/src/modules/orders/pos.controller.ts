import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { parsePositiveBigint } from './pos-drafts.service';
import { CompletePosOrderDto, SavePosDraftDto, UpdatePosDraftDto } from './dto/pos.dto';
import { PosOrdersService } from './pos-orders.service';

type Request = { auth: { user: { id: string } } };

function checkQuery(q: Record<string, string>, allowed: string[]) {
  if (Object.keys(q).some((k) => !allowed.includes(k)) || Object.values(q).some((v) => typeof v !== 'string')) {
    throw new BadRequestException('Tham số truy vấn không hợp lệ.');
  }
}

@Controller('pos')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC21')
export class PosController {
  constructor(
    private readonly pos: PosOrdersService,
    private readonly sessions: SessionService,
  ) {}

  @Get('options')
  @Header('Cache-Control', 'private, no-store')
  options(@Req() r: Request, @Headers('cookie') cookie: string | undefined, @Query() q: Record<string, string>) {
    checkQuery(q, ['q']);
    if ((q.q?.length ?? 0) > 100) {
      throw new BadRequestException('Từ khóa tìm kiếm quá dài.');
    }
    return this.pos.options(this.sessions.tokenFromCookie(cookie), r.auth.user.id, q.q?.trim() ?? '');
  }

  @Get('drafts')
  @Header('Cache-Control', 'private, no-store')
  listDrafts(@Req() r: Request, @Headers('cookie') cookie: string | undefined, @Query() q: Record<string, string>) {
    checkQuery(q, ['status', 'page']);
    if (!/^[1-9]\d{0,5}$/.test(q.page ?? '1')) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    const status = q.status ?? '';
    if (!['', 'OPEN', 'CONVERTED'].includes(status)) {
      throw new BadRequestException('Trạng thái đơn nháp không hợp lệ.');
    }
    return this.pos.listDrafts(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      status,
      Number(q.page ?? '1'),
    );
  }

  @Get('drafts/:id')
  @Header('Cache-Control', 'private, no-store')
  detailDraft(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Param('id') id: string,
    @Query() q: Record<string, string>,
  ) {
    checkQuery(q, []);
    return this.pos.detailDraft(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      parsePositiveBigint(id, 'Mã đơn nháp'),
    );
  }

  @Post('drafts')
  @Header('Cache-Control', 'private, no-store')
  createDraft(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: SavePosDraftDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.pos.createDraft(token, r.auth.user.id, body, key);
  }

  @Patch('drafts/:id')
  @Header('Cache-Control', 'private, no-store')
  updateDraft(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Param('id') id: string,
    @Body() body: UpdatePosDraftDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.pos.updateDraft(token, r.auth.user.id, parsePositiveBigint(id, 'Mã đơn nháp'), body, key);
  }

  @Delete('drafts/:id')
  @Header('Cache-Control', 'private, no-store')
  deleteDraft(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Param('id') id: string,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.pos.deleteDraft(token, r.auth.user.id, parsePositiveBigint(id, 'Mã đơn nháp'), key);
  }

  @Get('orders')
  @Header('Cache-Control', 'private, no-store')
  listOrders(@Req() r: Request, @Headers('cookie') cookie: string | undefined, @Query() q: Record<string, string>) {
    checkQuery(q, ['page']);
    if (!/^[1-9]\d{0,5}$/.test(q.page ?? '1')) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    return this.pos.listOrders(this.sessions.tokenFromCookie(cookie), r.auth.user.id, Number(q.page ?? '1'));
  }

  @Post('orders')
  @Header('Cache-Control', 'private, no-store')
  completeOrder(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: CompletePosOrderDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.pos.completeOrder(token, r.auth.user.id, body, key);
  }
}
