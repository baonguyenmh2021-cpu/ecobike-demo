import { requestJson } from '../../services/http-client';

export const formatVnd = (value: string) => {
  const [whole, fraction = ''] = value.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${grouped}${fraction && Number(fraction) ? `,${fraction}` : ''} ₫`;
};

export interface BankOrder {
  id: string; code: string; status: string; paymentStatus: string;
  total: string; paid: string; remaining: string; receiverName: string;
  holdExpiresAt: string | null;
}
export interface BankOrderDetail extends BankOrder {
  payments: Array<{ id: string; amount: string; bankReference: string; paidAt: string }>;
}
export const listBankOrders = (page: number) => requestJson<{
  page: number; pageSize: number; total: number; orders: BankOrder[];
}>(`/staff/payments?page=${page}`);
export const getBankOrder = (id: string) =>
  requestJson<BankOrderDetail>(`/staff/payments/${encodeURIComponent(id)}`);
export const confirmBankTransfer = (id: string, input: {
  amount: string; bankReference: string; evidenceNote: string;
}, csrf: string, key: string) => requestJson<{
  paymentId: string; paymentStatus: string; changed: boolean;
}>(`/staff/payments/${encodeURIComponent(id)}/bank-transfer`, {
  method: 'POST', headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
  body: JSON.stringify(input),
});
