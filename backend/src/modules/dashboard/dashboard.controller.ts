import { Controller, Get, Header, Headers, Query, Req, UseGuards } from '@nestjs/common';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionGuard } from '../auth/session.guard';
import { SessionService } from '../auth/session.service';
import { dashboardQuery } from './dashboard.query';
import { DashboardService } from './dashboard.service';

type AuthRequest = { auth: { user: { id: string } } };

@Controller('dashboard')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC54')
export class DashboardController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly sessions: SessionService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  read(
    @Req() request: AuthRequest,
    @Headers('cookie') cookie: string | undefined,
    @Query() query: Record<string, unknown>,
  ) {
    return this.dashboard.read(
      request.auth.user.id,
      this.sessions.tokenFromCookie(cookie),
      dashboardQuery(query),
    );
  }
}
