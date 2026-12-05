import {Controller,Get,Header,Query,StreamableFile,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {PermissionGuard} from '../auth/permission.guard';
import {Permissions} from '../auth/permissions.decorator';
import {ReportExportService} from './report-export.service';
@Controller('reports/export')
@UseGuards(SessionGuard,PermissionGuard)
@Permissions('UC44','UC45')
export class ReportExportController{
 constructor(private readonly exports:ReportExportService){}
 @Get()
 @Header('Cache-Control','private, no-store')
 @Header('X-Content-Type-Options','nosniff')
 async read(@Query() q:Record<string,unknown>){
  const file=await this.exports.read(q);
  return new StreamableFile(file.buffer,{type:file.type,disposition:`attachment; filename="${file.filename}"`,length:file.buffer.length});
 }
}
