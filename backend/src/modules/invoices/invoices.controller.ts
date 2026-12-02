import { BadRequestException, Body, Controller, Get, Headers, Param,
  Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { IssueInvoiceDto } from './dto/issue-invoice.dto';
import { InvoicesService } from './invoices.service';

function id(value: string) {
  if (!/^[1-9]\d*$/.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new BadRequestException('ID chứng từ không hợp lệ.');
  }
  return value;
}

@Controller('staff/invoices')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC22')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService,
    private readonly sessions: SessionService) {}

  @Get(':invoiceId')
  detail(@Param('invoiceId') invoiceId: string) {
    return this.invoices.detail(id(invoiceId));
  }

  @Post()
  issue(@Body() input: IssueInvoiceDto,
    @Req() request: { auth: { user: { id: string } } },
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key: string | undefined) {
    const token = this.sessions.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException();
    this.sessions.requireCsrf(token, csrf);
    return this.invoices.issue(input, key ?? '', request.auth.user.id);
  }
}
