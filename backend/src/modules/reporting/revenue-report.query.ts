import {BadRequestException} from '@nestjs/common';
import {inventoryReportQuery} from './inventory-report.query';
export function revenueReportQuery(query:Record<string,unknown>,now=new Date()) {
  if(Object.keys(query).some(k=>!['from','to','channel','page'].includes(k)) ||
    (query.channel!==undefined && !['ALL','ONLINE','POS'].includes(query.channel as string))) {
    throw new BadRequestException('Bộ lọc doanh thu không hợp lệ.');
  }
  const {from,to,page}=inventoryReportQuery(Object.fromEntries(Object.entries(query).filter(([k])=>k!=='channel')),now);
  return {from,to,page,channel:(query.channel as string|undefined)??'ALL'};
}
export type RevenueReportQuery=ReturnType<typeof revenueReportQuery>;
