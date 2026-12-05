import {BadRequestException,Controller,Get,Header,Headers,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';
import {PermissionGuard} from '../auth/permission.guard';
import {Permissions} from '../auth/permissions.decorator';
import {SessionService} from '../auth/session.service';
import {RbacReviewService} from './rbac-review.service';
@Controller('admin/rbac') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC61')
export class RbacReviewController {
  constructor(private readonly review:RbacReviewService,private readonly sessions:SessionService){}
  @Get() @Header('Cache-Control','private, no-store') read(@Req() r:{auth:{user:{id:string}}},@Headers('cookie') cookie:string|undefined,@Query() query:Record<string,unknown>){
    if(Object.keys(query).length)throw new BadRequestException('Tra cứu phân quyền không nhận tham số.');
    return this.review.read(r.auth.user.id,this.sessions.tokenFromCookie(cookie));
  }
}
