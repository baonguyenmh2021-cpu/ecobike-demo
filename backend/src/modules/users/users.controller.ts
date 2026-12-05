import {BadRequestException,Body,Controller,Get,Header,Headers,Param,Patch,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {PermissionGuard} from '../auth/permission.guard';
import {Permissions} from '../auth/permissions.decorator';
import {SessionService} from '../auth/session.service';
import {purchaseId} from '../procurement/procurement.service';
import {AccountStatusDto} from './users.dto';
import {UsersService} from './users.service';

export function accountQuery(q:Record<string,unknown>) {
  if(Object.keys(q).some(k=>!['q','status','page'].includes(k))||Object.values(q).some(v=>typeof v!=='string')||
    !/^[1-9]\d{0,5}$/.test(String(q.page??'1'))||String(q.q??'').length>100||/[\x00-\x1f\x7f]/.test(String(q.q??''))||
    !['','ACTIVE','LOCKED','PENDING_VERIFICATION'].includes(String(q.status??'')))throw new BadRequestException('Bộ lọc tài khoản không hợp lệ.');
  return {q:String(q.q??'').trim(),status:String(q.status??''),page:Number(q.page??1)};
}
type Request={auth:{user:{id:string}}};
@Controller('admin/users') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC62')
export class UsersController {
  constructor(private readonly users:UsersService,private readonly sessions:SessionService){}
  @Get() @Header('Cache-Control','private, no-store') list(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Query() query:Record<string,unknown>) {
    const q=accountQuery(query);return this.users.list(r.auth.user.id,this.sessions.tokenFromCookie(cookie),q.q,q.status,q.page);
  }
  @Get(':id') @Header('Cache-Control','private, no-store') detail(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Param('id') id:string,@Query() q:Record<string,unknown>) {
    if(Object.keys(q).length)throw new BadRequestException('Tham số không hợp lệ.');
    return this.users.detail(r.auth.user.id,this.sessions.tokenFromCookie(cookie),purchaseId(id));
  }
  @Patch(':id/status') @Header('Cache-Control','private, no-store') change(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Param('id') id:string,@Body() body:AccountStatusDto) {
    const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);
    return this.users.change(r.auth.user.id,token,purchaseId(id),body,key);
  }
}
