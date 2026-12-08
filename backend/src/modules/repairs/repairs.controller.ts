import {
  BadRequestException,
  Body,
  Controller,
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
import { parsePositiveBigint } from '../warranties/warranties-policy.service';
import {
  CreateRepairTicketDto,
  IssueRepairPartDto,
  QuoteRepairDto,
  RecordRepairProgressDto,
  RepairConsentDto,
  ReturnRepairPartDto,
  UpdateRepairStatusDto,
} from './repairs.dto';
import { checkRepairsListQuery } from './repairs-policy.service';
import { RepairsService } from './repairs.service';

type AuthRequest = { auth: { user: { id: string } } };

@Controller('repairs')
@UseGuards(SessionGuard)
export class RepairsController {
  constructor(
    private readonly repairs: RepairsService,
    private readonly sessions: SessionService,
  ) {}

  @Get('options')
  @Header('Cache-Control', 'private, no-store')
  options(
    @Req() r: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() q: Record<string, string>,
  ) {
    if (Object.keys(q).length > 0) {
      throw new BadRequestException('Tham số truy vấn không hợp lệ.');
    }
    return this.repairs.options(this.sessions.tokenFromCookie(cookie), r.auth.user.id);
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @Req() r: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() q: Record<string, string>,
  ) {
    const { page, status, search } = checkRepairsListQuery(q);
    return this.repairs.list(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      page,
      status,
      search,
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
  ) {
    return this.repairs.detail(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      parsePositiveBigint(id, 'ID phiếu sửa chữa'),
    );
  }

  @Get(':id/progress')
  @Header('Cache-Control', 'private, no-store')
  progressList(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
  ) {
    return this.repairs.progressList(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      parsePositiveBigint(id, 'ID phiếu sửa chữa'),
    );
  }

  @Post()
  @UseGuards(PermissionGuard)
  @Permissions('UC35')
  @Header('Cache-Control', 'private, no-store')
  create(
    @Req() r: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: CreateRepairTicketDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.repairs.createTicket(token, r.auth.user.id, body, key);
  }

  @Post(':id/quote')
  @UseGuards(PermissionGuard)
  @Permissions('UC35')
  @Header('Cache-Control', 'private, no-store')
  quote(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: QuoteRepairDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.repairs.quoteRepair(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID phiếu sửa chữa'),
      body,
      key,
    );
  }

  @Post(':id/consent')
  @UseGuards(PermissionGuard)
  @Permissions('UC35')
  @Header('Cache-Control', 'private, no-store')
  consent(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: RepairConsentDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.repairs.recordConsent(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID phiếu sửa chữa'),
      body,
      key,
    );
  }

  @Patch(':id/status')
  @UseGuards(PermissionGuard)
  @Permissions('UC35')
  @Header('Cache-Control', 'private, no-store')
  updateStatus(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: UpdateRepairStatusDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.repairs.updateStatus(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID phiếu sửa chữa'),
      body,
      key,
    );
  }

  @Post(':id/parts')
  @UseGuards(PermissionGuard)
  @Permissions('UC36')
  @Header('Cache-Control', 'private, no-store')
  issuePart(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: IssueRepairPartDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.repairs.issuePart(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID phiếu sửa chữa'),
      body,
      key,
    );
  }

  @Post(':id/parts/return')
  @UseGuards(PermissionGuard)
  @Permissions('UC36')
  @Header('Cache-Control', 'private, no-store')
  returnPart(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: ReturnRepairPartDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.repairs.returnPart(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID phiếu sửa chữa'),
      body,
      key,
    );
  }

  @Post(':id/progress')
  @UseGuards(PermissionGuard)
  @Permissions('UC37')
  @Header('Cache-Control', 'private, no-store')
  recordProgress(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: RecordRepairProgressDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.repairs.recordProgress(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID phiếu sửa chữa'),
      body,
      key,
    );
  }
}
