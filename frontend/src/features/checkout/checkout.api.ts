import { requestJson } from '../../services/http-client';

export type FulfillmentMethod = 'PICKUP' | 'DELIVERY';
export interface Quote {
  fulfillmentMethod: FulfillmentMethod;
  items: Array<{ sku: string; name: string; quantity: number;
    unitPrice: string; lineTotal: string; taxAmount: string }>;
  subtotal: string;
  shippingFee: string;
  taxAmount: string;
  total: string;
  quoteHash: string;
  note: string;
}

export interface PlaceOrderInput {
  receiverName: string;
  receiverPhone: string;
  receiverEmail: string;
  fulfillmentMethod: FulfillmentMethod;
  shippingAddress?: string;
  paymentPreference: 'PAY_AT_PICKUP' | 'COD' | 'BANK_TRANSFER';
  quoteHash: string;
}

export interface PlacedOrder {
  id: string;
  code: string;
  status: 'PLACED';
  paymentStatus: 'UNPAID';
  total: string;
  holdExpiresAt: string;
}

export const getQuote = (method: FulfillmentMethod) =>
  requestJson<Quote>(`/orders/quote?fulfillmentMethod=${method}`);

export const placeOrder = (input: PlaceOrderInput, csrfToken: string, key: string) =>
  requestJson<PlacedOrder>('/orders', { method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken, 'Idempotency-Key': key },
    body: JSON.stringify(input) });
