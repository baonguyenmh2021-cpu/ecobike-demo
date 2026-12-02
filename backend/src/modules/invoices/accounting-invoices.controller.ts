import { BadRequestException, Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { InvoicesService } from './invoices.service';

@Controller('accounting/invoices')
@UseGuards(SessionGuard,PermissionGuard)
@Permissions('UC38')
export class AccountingInvoicesController {
  constructor(private readonly invoices:InvoicesService) {}
  @Get()
  list(@Query() q:Record<string,string|undefined>) {
    if(Object.values(q).some(value=>typeof value!=='string')) throw new BadRequestException('Mỗi bộ lọc chỉ nhận một giá trị.');
    if(Object.keys(q).some(key=>!['page','q','invoiceType'].includes(key))) throw new BadRequestException('Bộ lọc chứng từ không hợp lệ.');
    if(q.page!==undefined && !/^[1-9]\d{0,5}$/.test(q.page)) throw new BadRequestException('Trang không hợp lệ.');
    if(q.q!==undefined && q.q.length>80) throw new BadRequestException('Từ khóa tối đa 80 ký tự.');
    if(q.invoiceType!==undefined && !['ORIGINAL','ADJUSTMENT','REPLACEMENT'].includes(q.invoiceType)) throw new BadRequestException('Loại chứng từ không hợp lệ.');
    return this.invoices.list(Number(q.page??1),q.q?.trim()??'',q.invoiceType??null);
  }
  @Get(':id')
  detail(@Param('id') id:string) {
    if(!/^[1-9]\d{0,18}$/.test(id) || BigInt(id)>9223372036854775807n) throw new BadRequestException('ID chứng từ không hợp lệ.');
    return this.invoices.detail(id);
  }
}
