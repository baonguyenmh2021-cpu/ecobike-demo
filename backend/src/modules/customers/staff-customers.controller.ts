import { BadRequestException, Body, Controller, Get, Headers, Param, Patch,
  Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { StaffCustomersService } from './staff-customers.service';
import { CreateStaffCustomerDto, UpdateStaffCustomerDto } from './dto/staff-customer.dto';

function positive(value: string | undefined, fallback: number, max: number) {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d*$/.test(value) || Number(value) > max) throw new BadRequestException();
  return Number(value);
}

function id(value: string) {
  if (!/^[1-9]\d*$/.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new BadRequestException('ID khách hàng không hợp lệ.');
  }
  return value;
}

interface StaffRequest { auth: { user: { id: string } } }

@Controller('staff/customers')
@Permissions('UC24')
@UseGuards(SessionGuard, PermissionGuard)
export class StaffCustomersController {
  constructor(private readonly customers: StaffCustomersService,
    private readonly sessions: SessionService) {}

  private writeToken(cookie: string | undefined, csrf: string | undefined) {
    const token = this.sessions.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException('Phiên không hợp lệ.');
    this.sessions.requireCsrf(token, csrf);
    return token;
  }

  @Get()
  list(@Query() query: Record<string, string | undefined>) {
    if (Object.keys(query).some((key) => !['page', 'limit', 'q'].includes(key))) {
      throw new BadRequestException('Bộ lọc không hợp lệ.');
    }
    const q = query.q?.trim() || null;
    if (q && q.length > 120) throw new BadRequestException('Từ khóa quá dài.');
    return this.customers.list(positive(query.page, 1, 100000),
      positive(query.limit, 20, 100), q);
  }

  @Get(':id')
  detail(@Param('id') value: string) { return this.customers.detail(id(value)); }

  @Post()
  create(@Req() request: StaffRequest, @Body() input: CreateStaffCustomerDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key: string | undefined) {
    return this.customers.create(request.auth.user.id,
      this.writeToken(cookie, csrf), input, key);
  }

  @Patch(':id')
  update(@Req() request: StaffRequest, @Param('id') value: string,
    @Body() input: UpdateStaffCustomerDto,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined) {
    return this.customers.update(request.auth.user.id,
      this.writeToken(cookie, csrf), id(value), input);
  }
}
