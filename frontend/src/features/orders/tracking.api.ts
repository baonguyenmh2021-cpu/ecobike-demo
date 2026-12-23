import { requestJson } from '../../services/http-client';

export interface TrackingDetail {
  code: string;
  cancellationToken: string;
  feedbackToken: string;
  status: string;
  paymentStatus: string;
  fulfillmentMethod: string;
  receiverName: string;
  receiverPhone: string | null;
  shippingAddress: string | null;
  subtotal: string;
  discountAmount: string;
  shippingFee: string;
  taxAmount: string;
  total: string;
  placedAt: string;
  holdExpiresAt: string | null;
  bankTransfer?: { amountDue: string; reference: string } | null;
  items: Array<{ sku: string; name: string; quantity: number;
    unitPrice: string; discountAmount: string; taxAmount: string }>;
  shipments: Array<{ status: string; trackingCode: string | null;
    deliveredAt: string | null }>;
}

export const getTracking = (code: string) =>
  requestJson<TrackingDetail>(`/orders/${encodeURIComponent(code)}/tracking`);

export const requestTrackingCode = (code: string, email: string) =>
  requestJson<{ status: string }>('/orders/tracking/request', { method: 'POST',
    body: JSON.stringify({ code, email }) });

export const verifyTrackingCode = (code: string, email: string, otp: string) =>
  requestJson<{ status: string }>('/orders/tracking/verify', { method: 'POST',
    body: JSON.stringify({ code, email, otp }) });

export const cancelOrder = (code: string, reason: string, token: string) =>
  requestJson<{ status: string; changed: boolean; refundStatus?: string }>(
    `/orders/${encodeURIComponent(code)}/cancel`, { method: 'POST',
      headers: { 'X-CSRF-Token': token }, body: JSON.stringify({ reason }) });
