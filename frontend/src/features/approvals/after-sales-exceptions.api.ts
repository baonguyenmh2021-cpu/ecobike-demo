import { requestJson } from '../../services/http-client';

export interface AfterSalesExceptionSummary {
  id: string;
  approvalType: 'RETURN_EXCEPTION' | 'WARRANTY_EXCEPTION';
  refType: 'return_requests' | 'warranty_requests';
  refId: string;
  refCode: string;
  refStatus: string;
  eligibilityStatus: string | null;
  orderCode: string | null;
  sku: string;
  productName: string;
  frameNumber: string | null;
  requestedAmount: string | null;
  status: string;
  expired: boolean;
  requesterName: string;
  approverName: string | null;
  reason: string | null;
  costResponsibility: string;
  outOfPolicyReason: string | null;
  decidedAt: string | null;
  createdAt: string;
  expiresAt: string | null;
}

export interface AfterSalesExceptionListResponse {
  page: number;
  pageSize: number;
  total: number;
  items: AfterSalesExceptionSummary[];
}

export interface AfterSalesExceptionDetail {
  id: string;
  approvalType: 'RETURN_EXCEPTION' | 'WARRANTY_EXCEPTION';
  refType: 'return_requests' | 'warranty_requests';
  refId: string;
  requestedBy: string;
  requesterName: string;
  approverId: string | null;
  approverName: string | null;
  requestedAmount: string | null;
  status: string;
  expired: boolean;
  reason: string | null;
  decidedAt: string | null;
  requestedVersion: number;
  createdAt: string;
  expiresAt: string | null;
  requestPayload: Record<string, unknown>;
  costResponsibility: 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT';
  decisionEvidence: string | null;
  returnRequest: {
    id: string;
    code: string;
    orderId: string;
    orderCode: string;
    sku: string;
    productName: string;
    requestType: string;
    requestedQty: number;
    approvedQty: number | null;
    status: string;
    qcStatus: string | null;
    reason: string;
    evidenceUrl: string | null;
    receivedAt: string | null;
  } | null;
  warrantyRequest: {
    id: string;
    code: string;
    vehicleUnitId: string;
    frameNumber: string;
    sku: string;
    productName: string;
    status: string;
    eligibilityStatus: string | null;
    eligibilityReason: string | null;
    description: string;
    evidenceUrl: string | null;
    receivedAt: string | null;
    policyVersion: string | null;
    warrantyStatus: string | null;
    startDate: string | null;
    endDate: string | null;
    batteryWarrantyEnd: string | null;
    motorWarrantyEnd: string | null;
  } | null;
}

export function listAfterSalesExceptions(page: number, type: string, status: string) {
  const params = new URLSearchParams({ page: String(page) });
  if (type) params.set('type', type);
  if (status) params.set('status', status);
  return requestJson<AfterSalesExceptionListResponse>(`/after-sales-exceptions?${params}`);
}

export function getAfterSalesExceptionDetail(id: string) {
  return requestJson<AfterSalesExceptionDetail>(`/after-sales-exceptions/${id}`);
}

export function decideAfterSalesException(
  id: string,
  body: {
    decision: 'APPROVED' | 'REJECTED';
    reason: string;
    costResponsibility?: 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT';
    approvedQty?: number;
    evidence?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    approvalId: string;
    approvalType: string;
    refType: string;
    refId: string;
    refCode: string;
    status: string;
    costResponsibility: string;
    technicalFindingPreserved?: boolean;
  }>(`/after-sales-exceptions/${id}/decision`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}
