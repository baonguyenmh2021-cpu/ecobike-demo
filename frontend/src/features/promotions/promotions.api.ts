import { requestJson } from '../../services/http-client';

export type PromotionProduct = { id: string; sku: string; name: string; status: string };

export type Promotion = {
  id: string;
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: string;
  startDate: string;
  endDate: string;
  minOrder: string | null;
  maxDiscount: string | null;
  channelScope: 'ALL' | 'ONLINE' | 'POS';
  maxUses: number | null;
  stackable: boolean;
  status: string;
  scopeType: 'ALL' | 'SKU';
  isPublic: boolean;
  version: number;
  usedCount: number;
  productIds: string[];
  products: PromotionProduct[];
  revision: string;
};

export type PromotionInput = {
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: string;
  startDate: string;
  endDate: string;
  minOrder: string | null;
  maxDiscount: string | null;
  channelScope: 'ALL' | 'ONLINE' | 'POS';
  maxUses: number | null;
  stackable: false;
  scopeType: 'ALL' | 'SKU';
  isPublic: boolean;
  productIds: string[];
};

export const promotionStatuses: Record<string, string> = {
  DRAFT: 'Bản nháp',
  ACTIVE: 'Đang áp dụng',
  INACTIVE: 'Ngừng áp dụng',
};

export const channelLabels: Record<string, string> = {
  ALL: 'Tất cả kênh',
  ONLINE: 'Đơn online',
  POS: 'Tại quầy (POS)',
};

export const scopeLabels: Record<string, string> = {
  ALL: 'Toàn danh mục',
  SKU: 'Theo danh sách SKU',
};

export function formatMoney(value: string | null): string {
  if (value === null) return 'Không giới hạn';
  const num = Number(value);
  return Number.isFinite(num) ? `${num.toLocaleString('vi-VN')} đ` : `${value} đ`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export function toVnDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const vn = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return vn.toISOString().slice(0, 16);
}

export function fromVnDateTimeLocal(local: string): string {
  if (!local) return '';
  return new Date(`${local}:00+07:00`).toISOString();
}

export const promotionList = (q: string, status: string, channel: string, page: number) =>
  requestJson<{ total: number; page: number; pageSize: number; promotions: Promotion[] }>(
    `/promotions?${new URLSearchParams({ q, status, channel, page: String(page) })}`,
  );

export const promotionOptions = (q = '') =>
  requestJson<{ products: PromotionProduct[] }>(`/promotions/options?${new URLSearchParams({ q })}`);

export const promotionDetail = (id: string) =>
  requestJson<Promotion>(`/promotions/${encodeURIComponent(id)}`);

export const savePromotion = (
  id: string | null,
  input: PromotionInput & { expectedRevision?: string; reason?: string },
  csrf: string,
  key: string,
) =>
  requestJson<Promotion>(id ? `/promotions/${encodeURIComponent(id)}` : '/promotions', {
    method: id ? 'PATCH' : 'POST',
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    body: JSON.stringify(input),
  });

export const transitionPromotion = (
  id: string,
  action: 'activate' | 'disable',
  input: { expectedRevision: string; reason: string },
  csrf: string,
  key: string,
) =>
  requestJson<Promotion>(`/promotions/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    body: JSON.stringify(input),
  });

export type PromotionQuoteResponse = {
  eligible: true;
  channel: 'ONLINE' | 'POS';
  previewOnly: true;
  id: string;
  code: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: string;
  channelScope: string;
  scopeType: 'ALL' | 'SKU';
  subtotal: string;
  eligibleSubtotal: string;
  discountAmount: string;
  finalMerchandise: string;
  eligibleProductIds: string[];
  requiresApproval: boolean;
  usedCount: number;
  maxUses: number | null;
};

export const quotePromotion = (input: {
  code: string;
  channel: 'ONLINE' | 'POS';
  items: Array<{ sku: string; quantity: number }>;
}) =>
  requestJson<PromotionQuoteResponse>('/promotions/quote', {
    method: 'POST',
    body: JSON.stringify(input),
  });
