import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import {
  AssessWarrantyDto,
  CreateWarrantyRequestDto,
  EscalateWarrantyExceptionDto,
  ReceiveWarrantyDto,
  StaffCreateWarrantyRequestDto,
  WarrantyGuestChallengeDto,
  WarrantyGuestVerifyDto,
} from './warranties.dto';
import { parsePositiveBigint } from './warranties-policy.service';
import { WarrantiesService } from './warranties.service';

type AuthRequest = { auth: { user: { id: string } } };
interface CookieResponse {
  cookie(name: string, value: string, options: Record<string, unknown>): unknown;
}

function checkQuery(q: Record<string, string>, allowed: string[]) {
  if (
    Object.keys(q).some((k) => !allowed.includes(k)) ||
    Object.values(q).some((v) => typeof v !== 'string')
  ) {
    throw new BadRequestException('Tham số truy vấn không hợp lệ.');
  }
}

@Controller('warranties')
export class WarrantiesController {
  constructor(
    private readonly warranties: WarrantiesService,
    private readonly sessions: SessionService,
  ) {}

  @Post('guest/challenge')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  challenge(@Body() body: WarrantyGuestChallengeDto) {
    return this.warranties.guestChallenge(body);
  }

  @Post('guest/verify')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async verify(
    @Body() body: WarrantyGuestVerifyDto,
    @Res({ passthrough: true }) response: CookieResponse,
  ) {
    const result = await this.warranties.guestVerify(body);
    response.cookie('ecobike_warranty_access', result.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/api',
      maxAge: 30 * 60_000,
    });
    return { status: result.status, frameNumber: result.frameNumber };
  }

  @Get('my')
  @UseGuards(SessionGuard, PermissionGuard)
  @Permissions('UC18')
  @Header('Cache-Control', 'private, no-store')
  my(
    @Req() r: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() q: Record<string, string>,
  ) {
    checkQuery(q, []);
    return this.warranties.listCustomerWarranties(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
    );
  }

  @Get('lookup')
  @Header('Cache-Control', 'private, no-store')
  lookup(
    @Headers('cookie') cookie: string | undefined,
    @Query() q: Record<string, string>,
  ) {
    checkQuery(q, ['frameNumber']);
    const frameNumber = q.frameNumber?.trim();
    if (!frameNumber || frameNumber.length > 100) {
      throw new BadRequestException('Số khung xe không hợp lệ.');
    }
    return this.warranties.lookupPublicByFrame(frameNumber, cookie);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(@Param('id') id: string, @Headers('cookie') cookie: string | undefined) {
    return this.warranties.lookupPublicById(
      parsePositiveBigint(id, 'ID bảo hành'),
      cookie,
    );
  }
}

@Controller('warranty-requests')
export class WarrantyRequestsController {
  constructor(
    private readonly warranties: WarrantiesService,
    private readonly sessions: SessionService,
  ) {}

  @Post()
  @Header('Cache-Control', 'private, no-store')
  createPublic(
    @Body() body: CreateWarrantyRequestDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('x-warranty-token') warrantyToken: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
  ) {
    return this.warranties.createPublicWarrantyRequest(
      body,
      cookie,
      csrf,
      warrantyToken,
      key,
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(@Param('id') id: string, @Headers('cookie') cookie: string | undefined) {
    return this.warranties.getPublicWarrantyRequestDetail(
      parsePositiveBigint(id, 'ID yêu cầu bảo hành'),
      cookie,
    );
  }

  @Post(':id/receive')
  @UseGuards(SessionGuard, PermissionGuard)
  @Permissions('UC33')
  @Header('Cache-Control', 'private, no-store')
  receive(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: ReceiveWarrantyDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.warranties.receiveWarrantyRequest(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID yêu cầu bảo hành'),
      body,
      key,
    );
  }

  @Patch(':id/assessment')
  @UseGuards(SessionGuard, PermissionGuard)
  @Permissions('UC34')
  @Header('Cache-Control', 'private, no-store')
  assess(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: AssessWarrantyDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.warranties.assessWarrantyRequest(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID yêu cầu bảo hành'),
      body,
      key,
    );
  }

  @Post(':id/exception')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  escalate(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: EscalateWarrantyExceptionDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.warranties.escalateException(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID yêu cầu bảo hành'),
      body,
      key,
    );
  }
}

@Controller('staff/warranty-requests')
@UseGuards(SessionGuard)
export class StaffWarrantyRequestsController {
  constructor(
    private readonly warranties: WarrantiesService,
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
    if (!['', 'SUBMITTED', 'RECEIVED', 'ASSESSED', 'APPROVED', 'REJECTED'].includes(status)) {
      throw new BadRequestException('Bộ lọc trạng thái không hợp lệ.');
    }
    const search = (q.search ?? '').trim();
    if (search.length > 100) {
      throw new BadRequestException('Từ khóa tìm kiếm quá dài.');
    }
    return this.warranties.listStaffWarrantyRequests(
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
    return this.warranties.staffDetail(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      parsePositiveBigint(id, 'ID yêu cầu bảo hành'),
    );
  }

  @Post()
  @UseGuards(PermissionGuard)
  @Permissions('UC33')
  @Header('Cache-Control', 'private, no-store')
  createStaff(
    @Req() r: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: StaffCreateWarrantyRequestDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.warranties.createStaffWarrantyRequest(token, r.auth.user.id, body, key);
  }
}
