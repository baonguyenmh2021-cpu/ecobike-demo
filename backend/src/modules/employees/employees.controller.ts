import {BadRequestException,Body,Controller,Get,Header,Headers,Param,Patch,Post,Query,Req,UseGuards} from '@nestjs/common';
import {SessionGuard} from '../auth/session.guard';import {PermissionGuard} from '../auth/permission.guard';import {Permissions} from '../auth/permissions.decorator';import {SessionService} from '../auth/session.service';
import {purchaseId} from '../procurement/procurement.service';
import {CreateEmployeeDto,UpdateEmployeeDto} from './employees.dto';import {EmployeesService} from './employees.service';
type Request={auth:{user:{id:string}}};
export function employeeQuery(q:Record<string,unknown>,candidates=false){
 if(Object.keys(q).some(k=>!(candidates?['q','page']:['q','status','page']).includes(k))||Object.values(q).some(v=>typeof v!=='string')||!/^[1-9]\d{0,5}$/.test(String(q.page??'1'))||String(q.q??'').length>100||/[\x00-\x1f\x7f]/.test(String(q.q??''))||!['','ACTIVE','INACTIVE'].includes(String(q.status??'')))throw new BadRequestException('Bộ lọc nhân viên không hợp lệ.');
 return {q:String(q.q??'').trim(),status:String(q.status??''),page:Number(q.page??1)};
}
@Controller('employees') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC46')
export class EmployeesController{
 constructor(private readonly employees:EmployeesService,private readonly sessions:SessionService){}
 @Get() @Header('Cache-Control','private, no-store') list(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Query() q:Record<string,unknown>){const f=employeeQuery(q);return this.employees.list(r.auth.user.id,this.sessions.tokenFromCookie(cookie),f.q,f.status,f.page);}
 @Get('candidates') @Header('Cache-Control','private, no-store') candidates(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Query() q:Record<string,unknown>){const f=employeeQuery(q,true);return this.employees.candidates(r.auth.user.id,this.sessions.tokenFromCookie(cookie),f.q,f.page);}
 @Get(':id') @Header('Cache-Control','private, no-store') detail(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Param('id') id:string,@Query() q:Record<string,unknown>){if(Object.keys(q).length)throw new BadRequestException('Tham số không hợp lệ.');return this.employees.detail(r.auth.user.id,this.sessions.tokenFromCookie(cookie),purchaseId(id));}
 @Post() create(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Body() body:CreateEmployeeDto){const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.employees.save(r.auth.user.id,token,body,key,null);}
 @Patch(':id') update(@Req() r:Request,@Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key='',@Param('id') id:string,@Body() body:UpdateEmployeeDto){const token=this.sessions.tokenFromCookie(cookie);this.sessions.requireCsrf(token,csrf);return this.employees.save(r.auth.user.id,token,body,key,purchaseId(id));}
}
