import { BadRequestException, Body, Controller, Get, Header, Headers, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { purchaseId } from '../procurement/procurement.service';
import { PromotionFieldsDto, PromotionTransitionDto, UpdatePromotionDto } from './promotions.dto';
import { PromotionsService } from './promotions.service';

type Request = { auth: { user: { id: string } } };

function checkQuery(q: Record<string, string>, allowed: string[]) {
  if (Object.keys(q).some((k) => !allowed.includes(k)) || Object.values(q).some((v) => typeof v !== 'string')) {
    throw new BadRequestException('Bộ lọc không hợp lệ.');
  }
}

@Controller('promotions')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC48')
export class PromotionsController {
  constructor(
    private readonly promotions: PromotionsService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Req() r: Request, @Headers('cookie') cookie: string | undefined, @Query() q: Record<string, string>) {
    checkQuery(q, ['q', 'status', 'channel', 'page']);
    if (!/^[1-9]\d{0,5}$/.test(q.page ?? '1')) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    if ((q.q?.length ?? 0) > 80) {
      throw new BadRequestException('Từ khóa tìm kiếm quá dài.');
    }
    const status = q.status ?? '';
    const channel = q.channel ?? '';
    if (!['', 'DRAFT', 'ACTIVE', 'INACTIVE'].includes(status) || !['', 'ALL', 'ONLINE', 'POS'].includes(channel)) {
      throw new BadRequestException('Bộ lọc trạng thái hoặc kênh không hợp lệ.');
    }
    return this.promotions.list(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      q.q?.trim() ?? '',
      status,
      channel,
      Number(q.page ?? '1'),
    );
  }

  @Get('options')
  @Header('Cache-Control', 'private, no-store')
  options(@Req() r: Request, @Headers('cookie') cookie: string | undefined, @Query() q: Record<string, string>) {
    checkQuery(q, ['q']);
    if ((q.q?.length ?? 0) > 100) {
      throw new BadRequestException('Từ khóa tìm kiếm quá dài.');
    }
    return this.promotions.options(this.sessions.tokenFromCookie(cookie), r.auth.user.id, q.q?.trim() ?? '');
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Param('id') id: string,
    @Query() q: Record<string, string>,
  ) {
    checkQuery(q, []);
    return this.promotions.detail(this.sessions.tokenFromCookie(cookie), r.auth.user.id, purchaseId(id));
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  create(
    @Req() r: Request,
    @Body() body: PromotionFieldsDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.promotions.save(token, r.auth.user.id, body, key, null);
  }

  @Patch(':id')
  @Header('Cache-Control', 'private, no-store')
  update(
    @Req() r: Request,
    @Param('id') id: string,
    @Body() body: UpdatePromotionDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.promotions.save(token, r.auth.user.id, body, key, purchaseId(id));
  }

  @Post(':id/activate')
  @Header('Cache-Control', 'private, no-store')
  activate(
    @Req() r: Request,
    @Param('id') id: string,
    @Body() body: PromotionTransitionDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.promotions.transition(token, r.auth.user.id, purchaseId(id), body, key, 'ACTIVE');
  }

  @Post(':id/disable')
  @Header('Cache-Control', 'private, no-store')
  disable(
    @Req() r: Request,
    @Param('id') id: string,
    @Body() body: PromotionTransitionDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.promotions.transition(token, r.auth.user.id, purchaseId(id), body, key, 'INACTIVE');
  }
}
