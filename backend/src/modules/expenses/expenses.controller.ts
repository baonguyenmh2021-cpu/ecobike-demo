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
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionGuard } from '../auth/session.guard';
import { SessionService } from '../auth/session.service';
import { parsePositiveBigint } from '../warranties/warranties-policy.service';
import {
  AdjustExpenseDto,
  CloseExpensePeriodDto,
  ConfirmExpenseDto,
} from './expenses.dto';
import { ExpensesService, parseExpensePeriodMonth } from './expenses.service';

type AuthRequest = { auth: { user: { id: string } } };

@Controller('expenses')
@UseGuards(SessionGuard, PermissionGuard)
export class ExpensesController {
  constructor(
    private readonly expenses: ExpensesService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @Req() request: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.expenses.list(
      request.auth.user.id,
      this.sessions.tokenFromCookie(cookie),
      query,
    );
  }

  @Get('periods')
  @Header('Cache-Control', 'private, no-store')
  periods(
    @Req() request: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.expenses.periods(
      request.auth.user.id,
      this.sessions.tokenFromCookie(cookie),
      query,
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  detail(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
  ) {
    return this.expenses.detail(
      request.auth.user.id,
      this.sessions.tokenFromCookie(cookie),
      parsePositiveBigint(id, 'ID chứng từ chi phí'),
    );
  }

  @Post()
  @Permissions('UC41')
  @Header('Cache-Control', 'private, no-store')
  confirmExpense(
    @Req() request: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: ConfirmExpenseDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.expenses.confirmExpense(request.auth.user.id, token, body, key);
  }

  @Post(':id/adjustments')
  @Permissions('UC41')
  @Header('Cache-Control', 'private, no-store')
  adjustExpense(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: AdjustExpenseDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.expenses.adjustExpense(
      request.auth.user.id,
      token,
      parsePositiveBigint(id, 'ID chứng từ chi phí gốc'),
      body,
      key,
    );
  }

  @Post('periods/:month/close')
  @Permissions('UC41')
  @Header('Cache-Control', 'private, no-store')
  closePeriod(
    @Req() request: AuthRequest,
    @Param('month') month: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: CloseExpensePeriodDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.expenses.closePeriod(
      request.auth.user.id,
      token,
      parseExpensePeriodMonth(month),
      body,
      key,
    );
  }
}
