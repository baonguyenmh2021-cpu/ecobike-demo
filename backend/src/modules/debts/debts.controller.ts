import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionGuard } from '../auth/session.guard';
import { DebtsService } from './debts.service';
import { PayDebtDto } from './dto/pay-debt.dto';
import { DebtSourceService } from './debt-source.service';

@Controller('debts')
@UseGuards(SessionGuard, PermissionGuard)
@Permissions('UC40')
export class DebtsController {
  constructor(private readonly debts: DebtsService,private readonly sources:DebtSourceService) {}

  @Get(':id/source')
  source(@Param('id') id:string,@Query() query:Record<string,unknown>,@Req() request:{auth:{user:{id:string}}}){
    if(!/^[1-9]\d{0,18}$/.test(id)||BigInt(id)>9223372036854775807n||Object.keys(query).length)throw new BadRequestException('ID hoặc tham số không hợp lệ.');
    return this.sources.inspect(id,request.auth.user.id);
  }

  @Get(':id')
  detail(@Param('id') id: string, @Query() query: Record<string,string|undefined>) {
    if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id)>9223372036854775807n) throw new BadRequestException('ID công nợ không hợp lệ.');
    if (Object.keys(query).some(key=>key!=='page') || (query.page!==undefined && !/^[1-9]\d{0,5}$/.test(query.page))) {
      throw new BadRequestException('Trang lịch sử không hợp lệ.');
    }
    return this.debts.detail(id,Number(query.page??1));
  }

  @Post(':id/payments')
  @Permissions('UC41')
  pay(@Param('id') id: string, @Body() input: PayDebtDto,
    @Req() request: { auth: { user: { id: string } } },
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-csrf-token') csrf: string | undefined,
    @Headers('idempotency-key') key: string | undefined) {
    if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id)>9223372036854775807n) throw new BadRequestException('ID công nợ không hợp lệ.');
    const token = this.debts.tokenFromCookie(cookie);
    if (!token) throw new UnauthorizedException();
    this.debts.requireCsrf(token, csrf);
    return this.debts.pay(id, input, key ?? '', request.auth.user.id);
  }

  @Get()
  list(@Query() query: Record<string, string | undefined>) {
    const allowed = ['page', 'partyType', 'status', 'overdue'];
    if (Object.keys(query).some((key) => !allowed.includes(key))) {
      throw new BadRequestException('Bộ lọc công nợ không hợp lệ.');
    }
    if (query.page && !/^[1-9]\d{0,5}$/.test(query.page)) {
      throw new BadRequestException('Trang không hợp lệ.');
    }
    if (query.partyType && !['CUSTOMER', 'SUPPLIER'].includes(query.partyType)) {
      throw new BadRequestException('Đối tượng công nợ không hợp lệ.');
    }
    if (query.status && !/^[A-Z_]{2,30}$/.test(query.status)) {
      throw new BadRequestException('Trạng thái công nợ không hợp lệ.');
    }
    if (query.overdue && !['true', 'false'].includes(query.overdue)) {
      throw new BadRequestException('Bộ lọc quá hạn không hợp lệ.');
    }
    return this.debts.list(Number(query.page ?? 1), query.partyType ?? null,
      query.status ?? null, query.overdue === 'true' ? true : query.overdue === 'false' ? false : null);
  }
}
