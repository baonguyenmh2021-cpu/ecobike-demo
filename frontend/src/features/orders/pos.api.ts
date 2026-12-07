import { requestJson } from '../../services/http-client';

export interface PosProductOption {
  id: string;
  sku: string;
  name: string;
  productKind: string;
  listPrice: string;
  available: number;
  policyVersion: string | null;
}

export interface PosVehicleUnitOption {
  id: string;
  productId: string;
  frameNumber: string;
  motorNumber: string | null;
  batterySerial: string | null;
}

export interface PosCustomerOption {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
}

export interface PosDiscountPolicy {
  maxAmount: string | null;
  maxPercent: string | null;
  configured: boolean;
}

export interface PosPricedLine {
  productId: string;
  sku: string;
  name: string;
  productKind: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
  taxAmount: string;
  available: number;
  status: string;
  policyVersion: string | null;
}

export interface PosApprovalSummary {
  id: string;
  status: string;
  requestedAmount: string | null;
  requestedVersion: number;
  expiresAt: string | null;
  expired: boolean;
  quoteMatches: boolean;
  approverUsername: string | null;
  decidedAt: string | null;
  reason: string | null;
}

export interface PosDraft {
  id: string;
  employeeId: string;
  ownerUserId: string;
  ownerUsername: string;
  customerId: string | null;
  customerName: string | null;
  status: string;
  version: number;
  updatedAt: string;
  expiresAt: string | null;
  expired: boolean;
  orderId: string | null;
  items: PosPricedLine[];
  promotionCode: string | null;
  promotionId: string | null;
  promoDiscountAmount: string;
  promoError: string | null;
  manualDiscountAmount: string;
  totalDiscountAmount: string;
  subtotal: string;
  taxAmount: string;
  total: string;
  note: string | null;
  policy: PosDiscountPolicy;
  requiresApproval: boolean;
  quoteHash: string;
  latestApproval: PosApprovalSummary | null;
  availableVehicles?: PosVehicleUnitOption[];
}

export interface PosCompletedOrder {
  orderId: string;
  orderCode: string;
  draftId: string;
  status: string;
  paymentStatus: string;
  subtotal: string;
  discountAmount: string;
  promotionCode: string | null;
  approvalId: string | null;
  taxAmount: string;
  total: string;
  completedAt: string;
  paymentId: string;
  cashTransactionId: string;
  paymentMethod: 'CASH' | 'BANK_TRANSFER';
  bankReference: string | null;
  issuedLines: Array<{
    orderItemId: string;
    productId: string;
    vehicleUnitId: string | null;
    frameNumber: string | null;
  }>;
  invoice: { id: string; code: string } | null;
}

export interface PosOrderListItem {
  id: string;
  code: string;
  status: string;
  paymentStatus: string;
  receiverName: string;
  subtotal: string;
  discountAmount: string;
  total: string;
  completedAt: string | null;
  promotionCode: string | null;
  approvalId: string | null;
  invoiceId: string | null;
  invoiceCode: string | null;
}

export const posOptions = (q = '') =>
  requestJson<{
    products: PosProductOption[];
    vehicleUnits: PosVehicleUnitOption[];
    customers: PosCustomerOption[];
    policy: PosDiscountPolicy;
  }>(`/pos/options?${new URLSearchParams({ q })}`);

export const posDraftsList = (status = 'OPEN', page = 1) =>
  requestJson<{ total: number; page: number; pageSize: number; drafts: PosDraft[] }>(
    `/pos/drafts?${new URLSearchParams({ status, page: String(page) })}`,
  );

export const posDraftDetail = (id: string) =>
  requestJson<PosDraft>(`/pos/drafts/${encodeURIComponent(id)}`);

export const savePosDraft = (
  id: string | null,
  input: {
    customerId: string | null;
    items: Array<{ productId: string; quantity: number }>;
    promotionCode: string | null;
    manualDiscountAmount: string | null;
    note: string | null;
    expectedVersion?: number;
  },
  csrf: string,
  key: string,
) =>
  requestJson<PosDraft>(id ? `/pos/drafts/${encodeURIComponent(id)}` : '/pos/drafts', {
    method: id ? 'PATCH' : 'POST',
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    body: JSON.stringify(input),
  });

export const deletePosDraft = (id: string, csrf: string, key: string) =>
  requestJson<{ id: string; status: string; deleted: boolean }>(
    `/pos/drafts/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    },
  );

export const completePosOrder = (
  input: {
    draftId: string;
    expectedVersion: number;
    quoteHash: string;
    paid: boolean;
    paymentMethod: 'CASH' | 'BANK_TRANSFER';
    bankReference?: string;
    vehicleAssignments: Array<{ productId: string; vehicleUnitId: string }>;
    issueInvoice?: boolean;
  },
  csrf: string,
  key: string,
) =>
  requestJson<PosCompletedOrder>('/pos/orders', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    body: JSON.stringify(input),
  });

export const posOrdersList = (page = 1) =>
  requestJson<{ total: number; page: number; pageSize: number; orders: PosOrderListItem[] }>(
    `/pos/orders?${new URLSearchParams({ page: String(page) })}`,
  );

export const requestDiscountException = (
  input: {
    draftId: string;
    expectedVersion: number;
    quoteHash: string;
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
    requestedAmount: string;
    quoteHash: string;
    expiresAt: string;
  }>('/discount-exceptions', {
    method: 'POST',
    headers: { 'X-CSRF-Token': csrf, 'Idempotency-Key': key },
    body: JSON.stringify(input),
  });
