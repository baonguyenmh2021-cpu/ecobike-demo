import {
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
import { AfterSalesExceptionDecisionDto } from '../warranties/warranties.dto';
import { parsePositiveBigint } from '../warranties/warranties-policy.service';
import {
  AfterSalesExceptionsService,
  checkExceptionQuery,
} from './after-sales-exceptions.service';

type AuthRequest = { auth: { user: { id: string } } };

@Controller('after-sales-exceptions')
@UseGuards(SessionGuard, PermissionGuard)
export class AfterSalesExceptionsController {
  constructor(
    private readonly exceptions: AfterSalesExceptionsService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  @Permissions('UC57')
  @Header('Cache-Control', 'private, no-store')
  list(
    @Req() r: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() q: Record<string, string>,
  ) {
    const { page, type, status } = checkExceptionQuery(q);
    return this.exceptions.list(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      page,
      type,
      status,
    );
  }

  @Get(':id')
  @Permissions('UC57')
  @Header('Cache-Control', 'private, no-store')
  detail(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
  ) {
    return this.exceptions.detail(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      parsePositiveBigint(id, 'ID hồ sơ ngoại lệ'),
    );
  }

  @Post(':id/decision')
  @Permissions('UC57')
  @Header('Cache-Control', 'private, no-store')
  decide(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: AfterSalesExceptionDecisionDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.exceptions.decide(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID hồ sơ ngoại lệ'),
      body,
      key,
    );
  }
}
