import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { BusinessException } from '../../common/exceptions/business.exception';
import { ErrorCode } from '../../common/enums/error-code.enum';

export const toCents=(value:string)=>{const [whole,fraction='']=value.split('.');return BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));};
export function exactMoney(value:bigint){const n=value<0n?-value:value;return `${value<0n?'-':''}${n/100n}.${(n%100n).toString().padStart(2,'0')}`;}
export function budgetPeriod(value:string){if(!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value))throw new BadRequestException('Kỳ ngân sách không hợp lệ.');return value;}
const validAmount=(value:string)=>/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(value);
@Injectable()
export class PurchaseBudgetService {
  constructor(private readonly tx:TransactionService){}
  async currentPeriod(client:PoolClient){return (await client.query<{period:string}>("SELECT to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS period")).rows[0].period;}

  async summary(client:PoolClient,period:string,candidate='0.00',lock=false){
    budgetPeriod(period);
    const setting=(await client.query<{setting_value:string}>(`SELECT setting_value FROM system_settings WHERE setting_key=$1 ${lock?'FOR UPDATE':''}`,[`PO_MONTHLY_BUDGET:${period}`])).rows[0];
    const used=(await client.query<{used:string}>(`SELECT COALESCE(sum(total_amount),0)::text AS used FROM purchase_orders
      WHERE status IN ('APPROVED','SENT','PARTIALLY_RECEIVED','RECEIVED','CLOSED')
        AND approved_at>=($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
        AND approved_at<(($1::date+interval '1 month')::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`,[`${period}-01`])).rows[0].used;
    const state=!setting?'MISSING':validAmount(setting.setting_value)?'CONFIGURED':'INVALID';
    const allocated=state==='CONFIGURED'?toCents(setting!.setting_value):null,committed=toCents(used),amount=toCents(candidate);
    return {period,timeZone:'Asia/Ho_Chi_Minh',state,allocated:allocated===null?null:exactMoney(allocated),used:exactMoney(committed),
      remaining:allocated===null?null:exactMoney(allocated-committed),candidate:exactMoney(amount),
      projectedRemaining:allocated===null?null:exactMoney(allocated-committed-amount),
      utilizationPercent:allocated!==null&&allocated>0n?exactMoney(committed*10000n/allocated):null,
      projectedUtilizationPercent:allocated!==null&&allocated>0n?exactMoney((committed+amount)*10000n/allocated):null};
  }
  async checkApproval(client:PoolClient,amount:string){
    const result=await this.summary(client,await this.currentPeriod(client),amount,true);
    if(result.state==='MISSING')throw new BusinessException(ErrorCode.PURCHASE_BUDGET_MISSING);
    if(result.state==='INVALID')throw new BusinessException(ErrorCode.PURCHASE_BUDGET_INVALID);
    // toCents accepts only nonnegative amounts; calculate signed remainder directly from allocated and used.
    if(toCents(amount)>toCents(result.allocated!)-toCents(result.used))throw new BusinessException(ErrorCode.PURCHASE_BUDGET_EXCEEDED);
    return result;
  }
  async read(period:string){return this.tx.run(async client=>{await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');return this.summary(client,period);});}
  async readCurrent(){return this.tx.run(async client=>{await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');return this.summary(client,await this.currentPeriod(client));});}

  async configure(period:string,input:{amount:string;expectedAmount:string|null;reason:string},key:string,actor:string){
    budgetPeriod(period);const reason=input.reason.trim();
    if(!validAmount(input.amount)||(input.expectedAmount!==null&&input.expectedAmount!=='INVALID'&&!validAmount(input.expectedAmount))||reason.length<5||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cấu hình không hợp lệ.');
    const operationKey=`PO_BUDGET:${key.toLowerCase()}`,payload={actor,period,amount:exactMoney(toCents(input.amount)),expectedAmount:input.expectedAmount===null?null:input.expectedAmount==='INVALID'?'INVALID':exactMoney(toCents(input.expectedAmount)),reason};
    const fingerprint=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return this.tx.run(async client=>{
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);
      const prior=(await client.query<{data:{fingerprint:string;result:unknown}}>("SELECT after_json AS data FROM audit_logs WHERE action='PURCHASE_BUDGET_CONFIGURED' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1",[operationKey])).rows[0];
      if(prior){if(prior.data.fingerprint!==fingerprint)throw new ConflictException();return prior.data.result;}
      if(!(await client.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE",[actor])).rowCount)throw new ForbiddenException();
      // Serializes insertion when the setting does not exist; all existing-row writers then take FOR UPDATE.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`purchase-budget:${period}`]);
      const current=await this.summary(client,period,'0.00',true);
      if((current.state==='INVALID'?'INVALID':current.allocated)!==payload.expectedAmount)throw new ConflictException('Cấu hình đã thay đổi.');
      if(toCents(input.amount)<toCents(current.used))throw new BusinessException(ErrorCode.PURCHASE_BUDGET_BELOW_COMMITTED);
      await client.query(`INSERT INTO system_settings(setting_key,setting_value,updated_by,updated_at) VALUES ($1,$2,$3,now())
        ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_by=EXCLUDED.updated_by,updated_at=EXCLUDED.updated_at`,[`PO_MONTHLY_BUDGET:${period}`,payload.amount,actor]);
      const result=await this.summary(client,period);
      await client.query("INSERT INTO audit_logs(user_id,action,entity,before_json,after_json) VALUES ($1,'PURCHASE_BUDGET_CONFIGURED','system_settings',$2::jsonb,$3::jsonb)",[actor,JSON.stringify(current),JSON.stringify({operationKey,fingerprint,result,payload})]);
      return result;
    });
  }
}
