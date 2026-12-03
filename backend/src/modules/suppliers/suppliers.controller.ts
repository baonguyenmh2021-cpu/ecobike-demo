import {BadRequestException,Body,Controller,Get,Headers,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';import {PermissionGuard} from '../auth/permission.guard';import {Permissions} from '../auth/permissions.decorator';import {SessionService} from '../auth/session.service';import {purchaseId} from '../procurement/procurement.service';
import {SupplierFieldsDto,UpdateSupplierDto} from './suppliers.dto';import {SuppliersService} from './suppliers.service';
type Request={auth:{user:{id:string}}};
function query(q:Record<string,string>,allowed:string[]){if(Object.keys(q).some(k=>!allowed.includes(k))||Object.values(q).some(v=>typeof v!=='string')||!/^[1-9]\d{0,5}$/.test(q.page??'1'))throw new BadRequestException('Bộ lọc không hợp lệ.');return Number(q.page??1);}
@Controller('suppliers') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC47')
export class SuppliersController {
 constructor(private readonly suppliers:SuppliersService,private readonly sessions:SessionService){}
 @Get() list(@Req() r:Request,@Query() q:Record<string,string>){const page=query(q,['q','status','page']);if((q.q?.length??0)>100||!['','ACTIVE','INACTIVE','UNSPECIFIED'].includes(q.status??''))throw new BadRequestException('Bộ lọc không hợp lệ.');return this.suppliers.list(r.auth.user.id,q.q?.trim()??'',q.status??'',page);}
 @Get(':id') detail(@Req() r:Request,@Param('id') id:string,@Query() q:Record<string,string>){if(Object.keys(q).length)throw new BadRequestException('Tham số không hợp lệ.');return this.suppliers.detail(r.auth.user.id,purchaseId(id));}
 @Get(':id/history') history(@Req() r:Request,@Param('id') id:string,@Query() q:Record<string,string>){const page=query(q,['kind','page']),kind=q.kind??'orders';if(!['orders','debts','shipments'].includes(kind))throw new BadRequestException('Loại lịch sử không hợp lệ.');return this.suppliers.history(r.auth.user.id,purchaseId(id),kind,page);}
 @Post() create(@Req() r:Request,@Body() body:SupplierFieldsDto,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.suppliers.save(r.auth.user.id,body,key,null);}
 @Patch(':id') update(@Req() r:Request,@Param('id') id:string,@Body() body:UpdateSupplierDto,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.suppliers.save(r.auth.user.id,body,key,purchaseId(id));}
}
