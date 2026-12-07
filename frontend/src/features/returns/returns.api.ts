import { requestJson } from '../../services/http-client';

export interface ReturnEligibilityItem {
  orderItemId: string;
  productId: string;
  sku: string;
  name: string;
  productKind: string;
  orderedQty: number;
  remainingQty: number;
  unitPrice: string;
  vehicleUnitId: string | null;
  frameNumber: string | null;
  estimatedUnitNet: string;
  estimatedUnitTax: string;
}

export interface ReturnEligibility {
  orderId: string;
  orderCode: string;
  channel: string;
  orderStatus: string;
  paymentStatus: string;
  deliveredAt: string | null;
  returnWindowDays: number;
  withinReturnWindow: boolean;
  orderEligible: boolean;
  returnToken: string | null;
  items: ReturnEligibilityItem[];
  existingReturns: Array<{
    id: string;
    code: string;
    orderItemId: string;
    requestType: string;
    requestedQty: number;
    approvedQty: number | null;
    status: string;
    qcStatus: string | null;
    receivedAt: string | null;
    completedAt: string | null;
  }>;
}

export interface StaffReturnSummary {
  id: string;
  code: string;
  orderId: string;
  orderCode: string;
  channel: string;
  sku: string;
  productName: string;
  requestType: string;
  requestedQty: number;
  approvedQty: number | null;
  status: string;
  qcStatus: string | null;
  receivedAt: string | null;
  inspectedAt: string | null;
  completedAt: string | null;
  netReturnAmount: string | null;
  taxReturnAmount: string | null;
  approvalType: string | null;
  approvalStatus: string | null;
}

export interface StaffReturnListResponse {
  page: number;
  pageSize: number;
  total: number;
  returns: StaffReturnSummary[];
  capabilities: {
    canReceive: boolean;
    canQc: boolean;
    canDecideStandard: boolean;
    canDecideException: boolean;
    canAdjustInvoice: boolean;
    canRefund: boolean;
  };
}

export interface ReturnDetail {
  id: string;
  code: string;
  status: string;
  qcStatus: string | null;
  requestType: string;
  requestedQty: number;
  approvedQty: number | null;
  reason: string | null;
  evidenceUrl: string | null;
  receivedAt: string | null;
  inspectedAt: string | null;
  completedAt: string | null;
  netReturnAmount: string;
  taxReturnAmount: string;
  cogsReversalAmount: string;
  order: {
    id: string;
    code: string;
    channel: string;
    status: string;
    paymentStatus: string;
    deliveredAt: string | null;
    withinReturnWindow: boolean;
    returnWindowDays: number;
  };
  item: {
    orderItemId: string;
    productId: string;
    sku: string;
    name: string;
    productKind: string;
    orderedQty: number;
    unitPrice: string;
    vehicleUnitId: string | null;
    frameNumber: string | null;
  };
  approvalId: string | null;
  approvals: Array<{
    id: string;
    approvalType: string;
    status: string;
    requestedBy: string;
    requesterName: string;
    approverId: string | null;
    approverName: string | null;
    requestedAmount: string | null;
    reason: string | null;
    decidedAt: string | null;
    expiresAt: string | null;
    payload: Record<string, unknown> | null;
  }>;
  payments: Array<{
    id: string;
    method: string;
    amount: string;
    status: string;
  }>;
  refunds: Array<{
    id: string;
    amount: string;
    status: string;
    completed_at: string | null;
  }>;
  invoices: Array<{
    id: string;
    code: string;
    invoiceType: string;
    totalAmount: string;
    issuedAt: string | null;
  }>;
  audits: Array<{
    id: string;
    action: string;
    actor: string | null;
    occurredAt: string;
  }>;
  capabilities?: StaffReturnListResponse['capabilities'];
}

export function checkReturnEligibility(orderCode: string) {
  return requestJson<ReturnEligibility>(
    `/returns/eligibility?orderCode=${encodeURIComponent(orderCode.trim())}`,
  );
}

export function createPublicReturn(
  body: {
    orderCode: string;
    orderItemId: string;
    quantity: number;
    requestType: 'RETURN' | 'EXCHANGE';
    reason: string;
    frameNumber?: string;
    evidenceUrl?: string;
    verified?: boolean;
  },
  proofToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    id: string;
    code: string;
    status: string;
    withinReturnWindow: boolean;
    estimatedNetAmount: string;
    estimatedTaxAmount: string;
  }>('/returns', {
    method: 'POST',
    headers: {
      'X-CSRF-Token': proofToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function getPublicReturnDetail(id: string) {
  return requestJson<ReturnDetail>(`/returns/${id}`);
}

export function listStaffReturns(page: number, status: string, search: string) {
  const params = new URLSearchParams({ page: String(page) });
  if (status) params.set('status', status);
  if (search) params.set('search', search);
  return requestJson<StaffReturnListResponse>(`/staff/returns?${params}`);
}

export function getStaffReturnDetail(id: string) {
  return requestJson<ReturnDetail>(`/staff/returns/${id}`);
}

export function createStaffReturn(
  body: {
    orderId: string;
    orderItemId: string;
    quantity: number;
    requestType: 'RETURN' | 'EXCHANGE';
    reason: string;
    evidenceUrl?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{ id: string; code: string; status: string }>('/staff/returns', {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function receiveReturn(
  id: string,
  body: {
    proofValid: boolean;
    frameNumber?: string;
    conditionNote: string;
    evidenceUrl?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{ returnRequestId: string; code: string; status: string; qcStatus: string }>(
    `/staff/returns/${id}/receive`,
    {
      method: 'POST',
      headers: {
        'X-CSRF-Token': csrfToken,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(body),
    },
  );
}

export function escalateReturnException(
  id: string,
  body: {
    reason: string;
    evidenceUrl?: string;
    costResponsibility?: 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT';
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{ returnRequestId: string; approvalId: string; approvalType: string }>(
    `/staff/returns/${id}/exception`,
    {
      method: 'POST',
      headers: {
        'X-CSRF-Token': csrfToken,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(body),
    },
  );
}

export function recordReturnQc(
  id: string,
  body: { disposition: 'RESTOCKABLE' | 'UNSELLABLE' | 'REJECT_RETURN'; qcNote: string },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    returnRequestId: string;
    code: string;
    status: string;
    qcStatus: string;
    disposition: string;
  }>(`/returns/${id}/qc`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function decideReturn(
  id: string,
  body: { decision: 'APPROVED' | 'REJECTED'; reason: string; approvedQty?: number },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    returnRequestId: string;
    code: string;
    status: string;
    approvedQty: number;
    approvalId: string | null;
  }>(`/returns/${id}/decision`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}
