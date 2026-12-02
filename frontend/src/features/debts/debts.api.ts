import { requestJson } from '../../services/http-client';

export interface Debt { id: string; partyType: 'CUSTOMER'|'SUPPLIER'; partyId: string;
  partyName: string; sourceType: string; sourceId: string; dueAt: string|null;
  totalAmount: string; paidAmount: string; outstanding: string; status: string; overdue: boolean; }

export const listDebts = (page: number, partyType = '', status = '', overdue = '') => {
  const query = new URLSearchParams({ page: String(page) });
  if (partyType) query.set('partyType', partyType); if (status) query.set('status', status);
  if (overdue) query.set('overdue', overdue);
  return requestJson<{ page:number; pageSize:number; total:number; debts:Debt[] }>(`/debts?${query}`);
};

export const payDebt = (id: string, amount: string, cashAccount: 'CASH'|'BANK', csrf: string) =>
  requestJson<{ debtPaymentId:string; amount:string; status:string; changed:boolean }>(`/debts/${id}/payments`, {
    method: 'POST', headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ amount, cashAccount }),
  });
