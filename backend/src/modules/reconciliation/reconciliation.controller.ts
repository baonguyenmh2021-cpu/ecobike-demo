import { BadRequestException, Body, Controller, Get, Headers, Post, Query,
  Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionGuard } from '../auth/session.guard';
import { SessionService } from '../auth/session.service';
import { ReconcileTransactionDto } from './dto/reconcile-transaction.dto';
import { ReconciliationService } from './reconciliation.service';

@Controller('reconciliations')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC39')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService,
    private readonly sessions: SessionService) {}

  @Get()
  list(@Query() query: Record<string, string | undefined>) {
    if (Object.keys(query).some((key) => !['page', 'periodDate', 'status'].includes(key))) {
      throw new BadRequestException('Bộ lọc đối soát không hợp lệ.');
    }
    if (query.page && !/^[1-9]\d{0,5}$/.test(query.page)) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    if (query.periodDate && !/^\d{4}-\d{2}-\d{2}$/.test(query.periodDate)) {
      throw new BadRequestException('Kỳ đối soát không hợp lệ.');
    }
    if (query.status && !['MATCHED', 'MISMATCH'].includes(query.status)) {
      throw new BadRequestException('Trạng thái đối soát không hợp lệ.');
    }
    return this.reconciliation.list(Number(query.page ?? 1),
      query.periodDate ?? null, query.status ?? null);
  }

  @Post()
  reconcile(@Body() input: ReconcileTransactionDto,
    @Req() request: { auth: { user: { id: string } } },
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key: string | undefined) {
    const token = this.sessions.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException('Phiên không hợp lệ.');
    this.sessions.requireCsrf(token, csrf);
    return this.reconciliation.reconcile(input, key ?? '', request.auth.user.id);
  }
}
