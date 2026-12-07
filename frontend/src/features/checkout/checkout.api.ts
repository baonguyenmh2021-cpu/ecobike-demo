import { requestJson } from '../../services/http-client';

export type FulfillmentMethod = 'PICKUP' | 'DELIVERY';
export interface Quote {
  fulfillmentMethod: FulfillmentMethod;
  items: Array<{ sku: string; name: string; quantity: number;
    unitPrice: string; lineTotal: string; taxAmount: string }>;
  subtotal: string;
  discountAmount: string;
  promotionCode: string | null;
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
  promotionCode?: string;
}

export interface PlacedOrder {
  id: string;
  code: string;
  status: 'PLACED';
  paymentStatus: 'UNPAID';
  discountAmount?: string;
  promotionCode?: string | null;
  total: string;
  holdExpiresAt: string;
}

export const getQuote = (method: FulfillmentMethod, promotionCode?: string) => {
  const params = new URLSearchParams({ fulfillmentMethod: method });
  if (promotionCode?.trim()) params.set('promotionCode', promotionCode.trim());
  return requestJson<Quote>(`/orders/quote?${params.toString()}`);
};

export const placeOrder = (input: PlaceOrderInput, csrfToken: string, key: string) =>
  requestJson<PlacedOrder>('/orders', { method: 'POST',
    headers: { 'X-CSRF-Token': csrfToken, 'Idempotency-Key': key },
    body: JSON.stringify(input) });
