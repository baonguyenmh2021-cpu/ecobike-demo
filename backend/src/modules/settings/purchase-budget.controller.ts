import { Body, Controller, Get, Headers, Param, Put, Req, UseGuards } from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { SessionGuard } from '../auth/session.guard';
import { PermissionGuard } from '../auth/permission.guard';
import { Permissions } from '../auth/permissions.decorator';
import { SessionService } from '../auth/session.service';
import { PurchaseBudgetService, budgetPeriod } from './purchase-budget.service';
class BudgetDto {
  @IsString() @Matches(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/) amount!:string;
  @ValidateIf((_o,value)=>value!==null) @IsString() @Matches(/^(INVALID|(0|[1-9]\d{0,15})(\.\d{1,2})?)$/) expectedAmount!:string|null;
  @IsString() @MinLength(5) @MaxLength(1000) reason!:string;
}
@Controller('purchase-budgets') @UseGuards(SessionGuard,PermissionGuard) @Permissions('UC58')
export class PurchaseBudgetController {
  constructor(private readonly budgets:PurchaseBudgetService,private readonly sessions:SessionService){}
  @Get('current') current(){return this.budgets.readCurrent();}
  @Get(':period') read(@Param('period') period:string){return this.budgets.read(budgetPeriod(period));}
  @Put(':period') configure(@Param('period') period:string,@Body() body:BudgetDto,@Req() request:{auth:{user:{id:string}}},
    @Headers('cookie') cookie:string|undefined,@Headers('x-csrf-token') csrf:string|undefined,@Headers('idempotency-key') key=''){
    this.sessions.requireCsrf(this.sessions.tokenFromCookie(cookie),csrf);return this.budgets.configure(period,body,key,request.auth.user.id);
  }
}
