import { requestJson } from '../../services/http-client';

export interface Reconciliation {
  id: string;
  sourceType: 'PAYMENT' | 'REFUND';
  sourceId: string;
  gateway: string;
  periodDate: string;
  expectedAmount: string;
  gatewayAmount: string;
  gatewayFee: string;
  status: 'MATCHED' | 'MISMATCH';
  externalReference: string;
  sourceReference: string | null;
  sourceDate: string | null;
}

export interface ReconcileInput {
  sourceType: 'PAYMENT' | 'REFUND';
  sourceId: string;
  gateway: string;
  periodDate: string;
  externalReference: string;
  gatewayAmount: string;
  gatewayFee?: string;
}

export const listReconciliations = (page: number, periodDate = '', status = '') => {
  const query = new URLSearchParams({ page: String(page) });
  if (periodDate) query.set('periodDate', periodDate);
  if (status) query.set('status', status);
  return requestJson<{ page: number; pageSize: number; total: number;
    reconciliations: Reconciliation[] }>(`/reconciliations?${query}`);
};

export const reconcileTransaction = (input: ReconcileInput, csrf: string, key: string) =>
  requestJson<{ reconciliationId: string; status: 'MATCHED' | 'MISMATCH';
    mismatchReasons?: string[]; changed: boolean }>('/reconciliations', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
      body: JSON.stringify(input),
    });
