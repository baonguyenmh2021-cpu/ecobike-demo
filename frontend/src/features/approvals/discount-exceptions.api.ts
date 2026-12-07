import { requestJson } from '../../services/http-client';
import type { PosDiscountPolicy } from '../orders/pos.api';

export interface DiscountExceptionListItem {
  id: string;
  draftId: string;
  status: string;
  requestedAmount: string | null;
  requestedVersion: number;
  createdAt: string;
  expiresAt: string | null;
  expired: boolean;
  requester: string;
  approver: string | null;
  decidedAt: string | null;
  draftStatus: string;
  draftVersion: number;
  draftOrderId: string | null;
  promotionCode: string | null;
  subtotal: string | null;
  total: string | null;
}

export interface DiscountExceptionDetail {
  id: string;
  status: string;
  requestedVersion: number;
  requestedAmount: string | null;
  requester: string;
  approver: string | null;
  decidedAt: string | null;
  reason: string | null;
  createdAt: string;
  expiresAt: string | null;
  expired: boolean;
  selfRequested: boolean;
  canDecide: boolean;
  quoteChanged: boolean;
  revision: string;
  snapshot: {
    draftId?: string;
    draftVersion?: number;
    quoteHash?: string;
    subtotal?: string;
    promotionCode?: string | null;
    promoDiscountAmount?: string;
    manualDiscountAmount?: string;
    totalDiscountAmount?: string;
    taxAmount?: string;
    total?: string;
    reason?: string;
    items?: Array<{ productId: string; sku: string; name: string; quantity: number; unitPrice: string }>;
  } | null;
  draft: {
    id: string;
    status: string;
    version: number;
    orderId: string | null;
    expired: boolean;
    subtotal: string;
    totalDiscountAmount: string;
    total: string;
    quoteHash: string;
    items: Array<{ productId: string; sku: string; name: string; quantity: number; unitPrice: string }>;
  };
}

export const discountPolicyGet = () => requestJson<PosDiscountPolicy>('/discount-exceptions/policy');

export const discountPolicySave = (
  input: {
    maxAmount: string | null;
    maxPercent: string | null;
    expectedMaxAmount: string | null;
    expectedMaxPercent: string | null;
    reason: string;
  },
  csrf: string,
  key: string,
) =>
  requestJson<PosDiscountPolicy>('/discount-exceptions/policy', {
    method: 'PUT',
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    body: JSON.stringify(input),
  });

export const discountExceptionsList = (status: string, page: number) =>
  requestJson<{
    total: number;
    page: number;
    pageSize: number;
    isOwner: boolean;
    requests: DiscountExceptionListItem[];
  }>(`/discount-exceptions?${new URLSearchParams({ status, page: String(page) })}`);

export const discountExceptionDetail = (id: string) =>
  requestJson<DiscountExceptionDetail>(`/discount-exceptions/${encodeURIComponent(id)}`);

export const decideDiscountException = (
  id: string,
  input: {
    decision: 'APPROVED' | 'REJECTED';
    expectedRevision: string;
    reason: string;
    validHours?: number;
  },
  csrf: string,
  key: string,
) =>
  requestJson<{
    id: string;
    draftId: string;
    status: string;
    requestedVersion: number;
    requestedAmount: string | null;
    quoteHash: string;
    decidedAt: string;
    expiresAt: string | null;
  }>(`/discount-exceptions/${encodeURIComponent(id)}/decision`, {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    body: JSON.stringify(input),
  });
