import {BadRequestException,Injectable} from '@nestjs/common';
import {BusinessException} from '../../common/exceptions/business.exception';
import {ErrorCode} from '../../common/enums/error-code.enum';
import type {PoolClient} from 'pg';
import type {NewWarrantyPolicyDto} from './warranty-policies.dto';
export interface PolicySnapshot {versionCode:string;vehicleMonths:number;batteryMonths:number|null;motorMonths:number|null;terms:string;maintenanceSchedule:string|null;effectiveAt:string}

// Table owner: policy publication is insert-only, on the caller's transaction.
@Injectable()
export class WarrantyPoliciesService {
 freeze(input:NewWarrantyPolicyDto,effectiveAt:string):PolicySnapshot {
  const terms=input.terms.trim(),maintenanceSchedule=input.maintenanceSchedule?.trim()||null;
  if(terms.length<5||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(terms+(maintenanceSchedule??'')))throw new BadRequestException('Điều khoản bảo hành không hợp lệ.');
  return {versionCode:input.versionCode,vehicleMonths:input.vehicleMonths,batteryMonths:input.batteryMonths??null,motorMonths:input.motorMonths??null,terms,maintenanceSchedule,effectiveAt};
 }
 async available(c:PoolClient,version:string){
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['WARRANTY_POLICY_VERSION:'+version]);
  if((await c.query('SELECT 1 FROM warranty_policies WHERE version_code=$1',[version])).rowCount)throw new BusinessException(ErrorCode.WARRANTY_POLICY_VERSION_EXISTS);
 }
 async publish(c:PoolClient,policy:PolicySnapshot,actor:string,approvalId:string){
  await this.available(c,policy.versionCode);
  const id=(await c.query(`INSERT INTO warranty_policies(version_code,vehicle_months,battery_months,motor_months,terms,maintenance_schedule,effective_at,approved_by)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id::text AS id`,[policy.versionCode,policy.vehicleMonths,policy.batteryMonths,policy.motorMonths,policy.terms,policy.maintenanceSchedule,policy.effectiveAt,actor])).rows[0].id;
  await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES ($1,'WARRANTY_POLICY_PUBLISHED','warranty_policies',$2,$3::jsonb)",[actor,id,JSON.stringify({approvalId,policy})]);
 }
}
