import {BadRequestException} from '@nestjs/common';
import {AUDIT_ACTIONS,AUDIT_ENTITIES} from './audit-metadata';

function calendar(value:string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)&&value>='0001-01-01'&&value<='9999-12-31'&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}
function id(value:string) {return !value||/^[1-9]\d{0,18}$/.test(value)&&BigInt(value)<=9223372036854775807n;}
export function auditQuery(query:Record<string,unknown>,now=new Date()) {
  if(Object.keys(query).some(k=>!['actor','action','entity','entityId','from','to','page','limit'].includes(k))||
    Object.values(query).some(v=>typeof v!=='string'))throw new BadRequestException('Tham số nhật ký không hợp lệ.');
  const q=query as Record<string,string>;
  if(!id(q.actor??'')||!id(q.entityId??'')||q.entityId&&!q.entity||
    q.action&&!AUDIT_ACTIONS.includes(q.action as typeof AUDIT_ACTIONS[number])||
    q.entity&&!AUDIT_ENTITIES.includes(q.entity as typeof AUDIT_ENTITIES[number])||
    !/^[1-9]\d{0,5}$/.test(q.page??'1')||!['20','50','100'].includes(q.limit??'20'))throw new BadRequestException('Bộ lọc người dùng, hành động, đối tượng hoặc trang không hợp lệ.');
  const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(now).slice(0,7)+'-01';
  const next=new Date(month);next.setUTCMonth(next.getUTCMonth()+1);
  const from=q.from||month,to=q.to||next.toISOString().slice(0,10);
  if(Boolean(q.from)!==Boolean(q.to)||!calendar(from)||!calendar(to)||from>=to)throw new BadRequestException('Cần cặp ngày hợp lệ: từ ngày nhỏ hơn đến ngày; không gồm ngày kết thúc.');
  return {actor:q.actor??'',action:q.action??'',entity:q.entity??'',entityId:q.entityId??'',from,to,page:Number(q.page??1),limit:Number(q.limit??20)};
}
export type AuditQuery=ReturnType<typeof auditQuery>;
