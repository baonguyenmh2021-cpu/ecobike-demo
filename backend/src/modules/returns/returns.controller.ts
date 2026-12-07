import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import {
  CreateReturnDto,
  EscalateReturnExceptionDto,
  ReceiveReturnDto,
  RecordReturnQcDto,
  StaffCreateReturnDto,
} from './returns.dto';
import { parsePositiveBigint } from './returns-policy.service';
import { ReturnsService } from './returns.service';

type AuthRequest = { auth: { user: { id: string } } };

function checkQuery(q: Record<string, string>, allowed: string[]) {
  if (
    Object.keys(q).some((k) => !allowed.includes(k)) ||
    Object.values(q).some((v) => typeof v !== 'string')
  ) {
    throw new BadRequestException('Tham số truy vấn không hợp lệ.');
  }
}

@Controller('returns')
export class ReturnsController {
  constructor(
    private readonly returnsService: ReturnsService,
    private readonly sessions: SessionService,
  ) {}

  @Get('eligibility')
  @Header('Cache-Control', 'private, no-store')
  eligibility(
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Query() q: Record<string, string>,
  ) {
    checkQuery(q, ['orderCode']);
    const orderCode = q.orderCode?.trim();
    if (!orderCode || !/^[A-Za-z0-9-]{3,60}$/.test(orderCode)) {
      throw new BadRequestException('Mã đơn hàng không hợp lệ.');
    }
    return this.returnsService.checkEligibility(orderCode, cookie, csrf);
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  createPublic(
    @Body() body: CreateReturnDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('x-return-token') returnToken: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.returnsService.createPublicReturn(body, cookie, csrf, returnToken, key);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  publicDetail(
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
  ) {
    return this.returnsService.publicDetail(
      parsePositiveBigint(id, 'ID yêu cầu đổi trả'),
      cookie,
      csrf,
    );
  }

  @Post(':id/qc')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  qc(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: RecordReturnQcDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.returnsService.recordQc(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID yêu cầu đổi trả'),
      body,
      key,
    );
  }
}

@Controller('staff/returns')
@UseGuards(SessionGuard)
export class StaffReturnsController {
  constructor(
    private readonly returnsService: ReturnsService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @Req() r: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() q: Record<string, string>,
  ) {
    checkQuery(q, ['page', 'status', 'search']);
    if (!/^[1-9]\d{0,5}$/.test(q.page ?? '1')) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    const status = q.status ?? '';
    if (
      ![
        '',
        'REQUESTED',
        'RECEIVED_PENDING_APPROVAL',
        'APPROVED',
        'COMPLETED',
        'REJECTED',
        'CANCELED',
      ].includes(status)
    ) {
      throw new BadRequestException('Bộ lọc trạng thái không hợp lệ.');
    }
    const search = (q.search ?? '').trim();
    if (search.length > 60) {
      throw new BadRequestException('Từ khóa tìm kiếm quá dài.');
    }
    return this.returnsService.listStaff(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      Number(q.page ?? '1'),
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
    return this.returnsService.staffDetail(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      parsePositiveBigint(id, 'ID yêu cầu đổi trả'),
    );
  }

  @Post()
  @UseGuards(PermissionGuard)
  @Permissions('UC25')
  @Header('Cache-Control', 'private, no-store')
  createStaff(
    @Req() r: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: StaffCreateReturnDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.returnsService.createStaffReturn(token, r.auth.user.id, body, key);
  }

  @Post(':id/receive')
  @UseGuards(PermissionGuard)
  @Permissions('UC25')
  @Header('Cache-Control', 'private, no-store')
  receive(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: ReceiveReturnDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.returnsService.receiveReturn(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID yêu cầu đổi trả'),
      body,
      key,
    );
  }

  @Post(':id/exception')
  @Header('Cache-Control', 'private, no-store')
  escalate(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: EscalateReturnExceptionDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.returnsService.escalateException(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID yêu cầu đổi trả'),
      body,
      key,
    );
  }
}
