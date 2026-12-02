import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { CashService } from './cash.service';

@Controller('cash')
@UseGuards(SessionGuard,PermissionGuard)
@Permissions('UC43')
export class CashController {
  constructor(private readonly cash:CashService) {}
  @Get()
  list(@Query() q:Record<string,string|undefined>) {
    if(Object.keys(q).some(key=>!['page','account','direction','from','to'].includes(key))) throw new BadRequestException('Bộ lọc sổ quỹ không hợp lệ.');
    if(q.page!==undefined && !/^[1-9]\d{0,5}$/.test(q.page)) throw new BadRequestException('Trang không hợp lệ.');
    if(q.account!==undefined && !['BANK','CASH'].includes(q.account)) throw new BadRequestException('Tài khoản không hợp lệ.');
    if(q.direction!==undefined && !['IN','OUT'].includes(q.direction)) throw new BadRequestException('Loại thu chi không hợp lệ.');
    for(const value of [q.from,q.to]) {
      if(value!==undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000') || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value)) throw new BadRequestException('Ngày không hợp lệ.');
    }
    if(q.from && q.to && q.from>=q.to) throw new BadRequestException('Ngày kết thúc phải sau ngày bắt đầu.');
    return this.cash.list(Number(q.page??1),q.account??null,q.direction??null,q.from??null,q.to??null);
  }
}
