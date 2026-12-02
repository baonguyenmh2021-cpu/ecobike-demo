import { requestJson } from '../../services/http-client';

export interface DebtDetail {
  id:string;partyType:string;partyName:string;sourceType:string;sourceId:string;
  dueAt:string|null;status:string;totalAmount:string;paidAmount:string;outstanding:string;
  overdue:boolean;ledgerPaid:string;ledgerConsistent:boolean;page:number;pageSize:number;total:number;
  payments:Array<{id:string;amount:string;paidAt:string;paidBy:string|null;
    cashTransactionId:string|null;cashAccount:string|null;cashStatus:string|null}>;
}
export const getDebt = (id:string,page:number) => requestJson<DebtDetail>(`/debts/${id}?page=${page}`);

export interface Debt { id: string; partyType: 'CUSTOMER'|'SUPPLIER'; partyId: string;
  partyName: string; sourceType: string; sourceId: string; dueAt: string|null;
  totalAmount: string; paidAmount: string; outstanding: string; status: string; overdue: boolean; }

export const listDebts = (page: number, partyType = '', status = '', overdue = '') => {
  const query = new URLSearchParams({ page: String(page) });
  if (partyType) query.set('partyType', partyType); if (status) query.set('status', status);
  if (overdue) query.set('overdue', overdue);
  return requestJson<{ page:number; pageSize:number; total:number; debts:Debt[] }>(`/debts?${query}`);
};

export const payDebt = (id: string, amount: string, cashAccount: 'CASH'|'BANK', csrf: string, key: string) =>
  requestJson<{ debtPaymentId:string; amount:string; status:string; changed:boolean }>(`/debts/${id}/payments`, {
    method: 'POST', headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    body: JSON.stringify({ amount, cashAccount }),
  });
