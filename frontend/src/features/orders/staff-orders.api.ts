import { requestJson } from '../../services/http-client';

export interface StaffOrderRow {
  id: string; code: string; status: string; paymentStatus: string;
  total: string; placedAt: string; holdExpiresAt: string | null;
}
export interface StaffOrderDetail extends StaffOrderRow {
  fulfillmentMethod: string; receiverName: string; receiverPhone: string | null;
  shippingAddress: string | null;
  items: Array<{ id: string; sku: string; name: string; quantity: number;
    reservationStatus: string | null; reservationExpiresAt: string | null }>;
}
export function listStaffOrders(page: number, status: string) {
  const query = new URLSearchParams({ page: String(page) });
  if (status) query.set('status', status);
  return requestJson<{ page: number; pageSize: number; total: number;
    orders: StaffOrderRow[] }>(`/staff/orders?${query}`);
}
export const getStaffOrder = (id: string) =>
  requestJson<StaffOrderDetail>(`/staff/orders/${encodeURIComponent(id)}`);
export const confirmStaffOrder = (id: string, csrf: string) =>
  requestJson<{ status: string; changed: boolean }>(
    `/staff/orders/${encodeURIComponent(id)}/confirm`, {
      method: 'PATCH', headers: { 'X-CSRF-Token': csrf },
    });
