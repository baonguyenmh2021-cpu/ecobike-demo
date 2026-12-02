import { requestJson } from '../../services/http-client';

export interface Invoice {
  id: string; code: string; orderId: string; invoiceType: 'ORIGINAL' | 'ADJUSTMENT' | 'REPLACEMENT';
  parentInvoiceId: string | null; vatAmount: string | null;
  totalAmount: string; discountAmount: string | null;
  issuedAt: string | null; status: string;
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

export const getInvoice = (id: string, accounting=false) =>
  requestJson<Invoice>(`/${accounting?'accounting':'staff'}/invoices/${encodeURIComponent(id)}`);

export interface InvoiceList {total:number;page:number;pageSize:number;
  invoices:Array<Omit<Invoice,'snapshot'> & {orderCode:string}>;}
export const listInvoices=(page:number,q:string,invoiceType:string)=>{
  const query=new URLSearchParams({page:String(page)});
  if(q)query.set('q',q);if(invoiceType)query.set('invoiceType',invoiceType);
  return requestJson<InvoiceList>(`/accounting/invoices?${query}`);
};
