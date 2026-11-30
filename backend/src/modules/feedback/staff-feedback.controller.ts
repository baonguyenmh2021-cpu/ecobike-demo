import { BadRequestException, Body, Controller, Get, Headers, Param, Post,
  Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { StaffFeedbackService } from './staff-feedback.service';
import { AssignFeedbackDto, FeedbackMessageDto, ResolveFeedbackDto } from
  './dto/manage-feedback.dto';

function id(value: string) {
  if (!/^[1-9]\d*$/.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new BadRequestException('ID không hợp lệ.');
  }
  return value;
}

@Controller('staff/feedback')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC49')
export class StaffFeedbackController {
  constructor(private readonly feedback: StaffFeedbackService,
    private readonly sessions: SessionService) {}

  private csrf(cookie: string | undefined, supplied: string | undefined) {
    const token = this.sessions.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException();
    this.sessions.requireCsrf(token, supplied);
  }

  @Get()
  list(@Query('page') page?: string, @Query('status') status?: string) {
    if (page && (!/^[1-9]\d{0,5}$/.test(page))) throw new BadRequestException('Trang không hợp lệ.');
    if (status && !['OPEN', 'IN_PROGRESS', 'RESOLVED'].includes(status)) {
      throw new BadRequestException('Trạng thái không hợp lệ.');
    }
    return this.feedback.list(Number(page ?? 1), status ?? null);
  }

  @Get('assignees')
  assignees() { return this.feedback.assignees(); }

  @Get(':id')
  detail(@Param('id') value: string) { return this.feedback.detail(id(value)); }

  @Post(':id/assign')
  assign(@Param('id') value: string, @Req() request: { auth: { user: { id: string } } },
    @Body() input: AssignFeedbackDto, @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined) {
    this.csrf(cookie, csrf);
    return this.feedback.assign(id(value), id(input.employeeId), request.auth.user.id);
  }

  @Post(':id/messages')
  message(@Param('id') value: string, @Req() request: { auth: { user: { id: string } } },
    @Body() input: FeedbackMessageDto, @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined) {
    this.csrf(cookie, csrf);
    return this.feedback.message(id(value), request.auth.user.id, input.message.trim());
  }

  @Post(':id/resolve')
  resolve(@Param('id') value: string, @Req() request: { auth: { user: { id: string } } },
    @Body() input: ResolveFeedbackDto, @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined) {
    this.csrf(cookie, csrf);
    return this.feedback.resolve(id(value), request.auth.user.id, input.outcome.trim());
  }
}
