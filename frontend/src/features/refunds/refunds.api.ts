import { requestJson } from '../../services/http-client';

export interface Refund {
  id: string; orderId: string; orderCode: string; paymentId: string | null;
  returnRequestId: string | null; amount: string; status: string;
  bankReference: string | null; completedAt: string | null;
  failureReason: string | null;
}

export const listRefunds = (page: number) => requestJson<{
  page: number; pageSize: number; total: number; refunds: Refund[];
}>(`/staff/refunds?page=${page}`);

export const getRefund = (id: string) =>
  requestJson<Refund>(`/staff/refunds/${encodeURIComponent(id)}`);

export const createRefund = (input: { paymentId: string; amount: string;
  returnRequestId?: string; reason: string }, csrf: string, key: string) =>
  requestJson<{ refundId: string; status: string; changed: boolean }>(
    '/staff/refunds', { method: 'POST',
      headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
      body: JSON.stringify(input) });

export const settleRefund = (id: string, input: { status: 'SUCCESS' | 'FAILED';
  bankReference?: string; evidenceNote: string }, csrf: string, key: string) =>
  requestJson<{ refundId: string; status: string; changed: boolean }>(
    `/staff/refunds/${encodeURIComponent(id)}/settle`, { method: 'POST',
      headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
      body: JSON.stringify(input) });
