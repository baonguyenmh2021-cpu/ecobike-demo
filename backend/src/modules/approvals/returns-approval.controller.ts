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
import { ReturnDecisionDto } from '../returns/returns.dto';
import { parsePositiveBigint } from '../returns/returns-policy.service';
import { ReturnsApprovalService } from './returns-approval.service';

type AuthRequest = { auth: { user: { id: string } } };

@Controller()
@UseGuards(SessionGuard, PermissionGuard)
export class ReturnsApprovalController {
  constructor(
    private readonly approvals: ReturnsApprovalService,
    private readonly sessions: SessionService,
  ) {}

  @Get('approvals/returns')
  @Permissions('UC51')
  @Header('Cache-Control', 'private, no-store')
  list(
    @Req() r: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() q: Record<string, string>,
  ) {
    if (
      Object.keys(q).some((k) => !['page', 'status'].includes(k)) ||
      Object.values(q).some((v) => typeof v !== 'string')
    ) {
      throw new BadRequestException('Tham số truy vấn không hợp lệ.');
    }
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
        'REJECTED',
        'COMPLETED',
      ].includes(status)
    ) {
      throw new BadRequestException('Bộ lọc trạng thái không hợp lệ.');
    }
    return this.approvals.listForManager(
      this.sessions.tokenFromCookie(cookie),
      r.auth.user.id,
      Number(q.page ?? '1'),
      status,
    );
  }

  @Post('returns/:id/decision')
  @Permissions('UC51')
  @Header('Cache-Control', 'private, no-store')
  decide(
    @Req() r: AuthRequest,
    @Param('id') id: string,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key = '',
    @Body() body: ReturnDecisionDto,
  ) {
    const token = this.sessions.tokenFromCookie(cookie);
    this.sessions.requireCsrf(token, csrf);
    return this.approvals.decideStandardReturn(
      token,
      r.auth.user.id,
      parsePositiveBigint(id, 'ID yêu cầu đổi trả'),
      body,
      key,
    );
  }
}
