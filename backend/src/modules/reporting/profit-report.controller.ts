import {
  Controller,
  Get,
  Header,
  Headers,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionGuard } from '../auth/session.guard';
import { SessionService } from '../auth/session.service';
import { ProfitExportService } from './profit-export.service';
import { profitReportQuery } from './profit-report.query';
import { ProfitReportService } from './profit-report.service';

type AuthRequest = { auth: { user: { id: string } } };

@Controller('reports/profit')
@UseGuards(SessionGuard, PermissionGuard)
export class ProfitReportController {
  constructor(
    private readonly profit: ProfitReportService,
    private readonly profitExports: ProfitExportService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  @Permissions('UC59')
  @Header('Cache-Control', 'private, no-store')
  read(
    @Req() request: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.profit.read(
      request.auth.user.id,
      this.sessions.tokenFromCookie(cookie),
      profitReportQuery(query),
    );
  }

  @Get('export')
  @Permissions('UC59', 'UC45')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async exportFile(
    @Req() request: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    const file = await this.profitExports.read(
      request.auth.user.id,
      this.sessions.tokenFromCookie(cookie),
      query,
    );
    return new StreamableFile(file.buffer, {
      type: file.type,
      disposition: `attachment; filename="${file.filename}"`,
      length: file.buffer.length,
    });
  }
}
