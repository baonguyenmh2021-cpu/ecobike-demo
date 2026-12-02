import { requestJson } from '../../services/http-client';

export interface Invoice {
  id: string; code: string; orderId: string; invoiceType: 'ORIGINAL' | 'ADJUSTMENT';
  parentInvoiceId: string | null; vatAmount: string | null;
  totalAmount: string; discountAmount: string | null;
  issuedAt: string; status: string;
  snapshot: {
    kind: 'INTERNAL'; order?: { code: string; receiver_name: string };
    items?: Array<{ id: string; sku_snapshot: string | null;
      name_snapshot: string | null; quantity: number; unit_price: string }>;
    orderCode?: string; originalInvoiceId?: string; returnRequestId?: string;
  };
}

export const issueInvoice = (input: { orderId: string;
  invoiceType: 'ORIGINAL' | 'ADJUSTMENT'; returnRequestId?: string },
csrf: string, key: string) => requestJson<{ invoice: Invoice; changed: boolean }>(
  '/staff/invoices', { method: 'POST',
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    body: JSON.stringify(input) });

export const getInvoice = (id: string) =>
  requestJson<Invoice>(`/staff/invoices/${encodeURIComponent(id)}`);
