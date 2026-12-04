import { BadRequestException } from '@nestjs/common';

function date(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= '2000-01-01' && value <= '9999-12-31' &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function page(value: unknown) {
  if (value === undefined) return 1;
  if (typeof value !== 'string' || !/^[1-9]\d{0,5}$/.test(value)) {
    throw new BadRequestException('Trang phải từ 1 đến 999999.');
  }
  return Number(value);
}
export function inventoryReportQuery(query: Record<string, unknown>, now = new Date()) {
  const allowed = ['sku', 'from', 'to', 'page', 'movementPage', 'unitPage'];
  if (Object.keys(query).some(key => !allowed.includes(key))) {
    throw new BadRequestException('Bộ lọc báo cáo không được hỗ trợ.');
  }
  const local = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
  const first = local.slice(0, 7) + '-01';
  const next = new Date(first); next.setUTCMonth(next.getUTCMonth() + 1);
  const from = query.from ?? first, to = query.to ?? next.toISOString().slice(0, 10);
  if (!date(from) || !date(to) || from >= to) {
    throw new BadRequestException('Kỳ phải là ngày hợp lệ, từ ngày nhỏ hơn đến ngày (không gồm ngày kết thúc).');
  }
  if (query.sku !== undefined && (typeof query.sku !== 'string' || query.sku.length > 100 || /[\u0000-\u001f\u007f]/.test(query.sku))) {
    throw new BadRequestException('SKU không hợp lệ.');
  }
  return {sku: (query.sku as string | undefined)?.trim() ?? '', from, to,
    page: page(query.page), movementPage: page(query.movementPage), unitPage: page(query.unitPage)};
}
export type InventoryReportQuery = ReturnType<typeof inventoryReportQuery>;
