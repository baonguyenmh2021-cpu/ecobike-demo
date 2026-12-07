import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { parsePositiveBigint } from '../orders/pos-drafts.service';
import {
  ConfigureDiscountPolicyDto,
  CreateDiscountExceptionDto,
  DecideDiscountExceptionDto,
} from './discount-exception.dto';
import { DiscountExceptionService } from './discount-exception.service';

type Request = { auth: { user: { id: string } } };

function checkQuery(q: Record<string, string>, allowed: string[]) {
  if (Object.keys(q).some((k) => !allowed.includes(k)) || Object.values(q).some((v) => typeof v !== 'string')) {
    throw new BadRequestException('Tham số truy vấn không hợp lệ.');
  }
}

@Controller('discount-exceptions')
export class DiscountExceptionController {
  constructor(
    private readonly exceptions: DiscountExceptionService,
    private readonly sessions: SessionService,
  ) {}

  @Get('policy')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  policy(@Req() r: Request, @Headers('cookie') cookie: string | undefined, @Query() q: Record<string, string>) {
    checkQuery(q, []);
    return this.exceptions.readPolicy(this.sessions.tokenFromCookie(cookie), r.auth.user.id);
  }

  @Put('policy')
  @UseGuards(SessionGuard, PermissionGuard)
  @Permissions('UC56')
  @Header('Cache-Control', 'private, no-store')
  configurePolicy(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: ConfigureDiscountPolicyDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.exceptions.configurePolicy(token, r.auth.user.id, body, key);
  }

  @Get()
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  list(@Req() r: Request, @Headers('cookie') cookie: string | undefined, @Query() q: Record<string, string>) {
    checkQuery(q, ['status', 'page']);
    if (!/^[1-9]\d{0,5}$/.test(q.page ?? '1')) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    const status = q.status ?? '';
    if (!['', 'SUBMITTED', 'APPROVED', 'REJECTED'].includes(status)) {
      throw new BadRequestException('Bộ lọc trạng thái không hợp lệ.');
    }
    return this.exceptions.list(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      status,
      Number(q.page ?? '1'),
    );
  }

  @Get(':id')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'private, no-store')
  detail(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Param('id') id: string,
    @Query() q: Record<string, string>,
  ) {
    checkQuery(q, []);
    return this.exceptions.detail(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      parsePositiveBigint(id, 'Mã yêu cầu duyệt'),
    );
  }

  @Post()
  @UseGuards(SessionGuard, PermissionGuard)
  @Permissions('UC21')
  @Header('Cache-Control', 'private, no-store')
  create(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: CreateDiscountExceptionDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.exceptions.create(token, r.auth.user.id, body, key);
  }

  @Post(':id/decision')
  @UseGuards(SessionGuard, PermissionGuard)
  @Permissions('UC56')
  @Header('Cache-Control', 'private, no-store')
  decide(
    @Req() r: Request,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Param('id') id: string,
    @Body() body: DecideDiscountExceptionDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.exceptions.decide(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'Mã yêu cầu duyệt'),
      body,
      key,
    );
  }
}
