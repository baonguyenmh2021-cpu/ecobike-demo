import {Controller,Get,Header,Headers,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {PermissionGuard} from '../auth/permission.guard';
import {Permissions} from '../auth/permissions.decorator';
import {SessionService} from '../auth/session.service';
import {AuditService} from './audit.service';
import {auditQuery} from './audit.query';
@Controller('admin/audit-logs') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC64')
export class AuditController {
  constructor(private readonly audit:AuditService,private readonly sessions:SessionService){}
  @Get() @Header('Cache-Control','private, no-store') read(@Req() r:{auth:{user:{id:string}}},@Headers('cookie') cookie:string|undefined,@Query() q:Record<string,unknown>){
    return this.audit.read(r.auth.user.id,this.sessions.tokenFromCookie(cookie),auditQuery(q));
  }
}
