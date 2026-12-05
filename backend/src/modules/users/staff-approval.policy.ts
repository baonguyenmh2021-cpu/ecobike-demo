import {BadRequestException} from '@nestjs/common';
import {StaffAccountDto} from './staff-accounts.dto';
export function staffIntent(input:StaffAccountDto){
 if(!input||['username','email','roleId','expectedRoleRevision','employeeCode','department','reason'].some(k=>typeof(input as unknown as Record<string,unknown>)[k]!=='string'))throw new BadRequestException('Gói thông tin nhân sự không hợp lệ.');
 const p={username:input.username,email:input.email?.trim().toLowerCase(),roleId:input.roleId,expectedRoleRevision:input.expectedRoleRevision,employeeCode:input.employeeCode?.trim(),department:input.department?.trim(),reason:input.reason?.trim()};
 if(Object.values(p).some(v=>typeof v!=='string')||!/^[A-Za-z][A-Za-z0-9_]{2,39}$/.test(p.username)||!p.email||p.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)||!/^[1-9]\d{0,18}$/.test(p.roleId)||BigInt(p.roleId)>9223372036854775807n||!/^[a-f0-9]{64}$/.test(p.expectedRoleRevision)||!p.employeeCode||p.employeeCode.length>50||p.department.length>80||p.reason.length<5||p.reason.length>500||/[\x00-\x1f\x7f]/.test(p.employeeCode+p.department+p.reason))throw new BadRequestException('Gói thông tin nhân sự không hợp lệ.');
 return p;
}
export function staffReason(value:string){const reason=typeof value==='string'?value.trim():'';if(reason.length<5||reason.length>500||/[\x00-\x1f\x7f]/.test(reason))throw new BadRequestException('Cần lý do hợp lệ.');return reason;}
export function validStaffDecision(r:any,p:any,a:any){return !!a&&a.actor===r.approverId&&a.actor!==r.requestedBy&&a.data?.actorRole==='OWNER'&&a.data?.authority==='UC60_OWNER_APPROVAL'&&a.data?.decision===r.status&&a.data?.reason===r.reason&&a.data?.version===r.version&&a.data?.sourceRevision===p.intent.expectedRoleRevision&&a.data?.at===r.decidedAtExact;}
