import { requestJson } from '../../services/http-client';
import { formatWarrantyDateTime } from '../warranties/warranties.api';

export interface RepairOptionsResponse {
  accessories: Array<{
    id: string;
    sku: string;
    name: string;
    availableQty: number;
    averageUnitCost: string | null;
  }>;
  assessedClaims: Array<{
    id: string;
    code: string;
    frameNumber: string;
    productName: string;
    eligibilityStatus: string | null;
    exceptionStatus: string | null;
  }>;
}

export interface StaffRepairSummary {
  id: string;
  code: string;
  warrantyRequestId: string | null;
  warrantyRequestCode: string | null;
  vehicleUnitId: string;
  frameNumber: string;
  sku: string;
  productName: string;
  isWarranty: boolean;
  status: string;
  quotedCost: string | null;
  totalCost: string | null;
  quoteVersion: number;
  approvedQuoteVersion: number | null;
  receivedAt: string | null;
  deliveredAt: string | null;
}

export interface StaffRepairListResponse {
  page: number;
  pageSize: number;
  total: number;
  tickets: StaffRepairSummary[];
  capabilities: {
    canManageRepair: boolean;
    canManageParts: boolean;
    canUpdateProgress: boolean;
  };
}

export interface RepairDetail {
  id: string;
  code: string;
  status: string;
  isWarranty: boolean;
  diagnosis: string | null;
  intakeNote: string | null;
  quotedCost: string | null;
  totalCost: string | null;
  approvedAt: string | null;
  customerApprovalRef: string | null;
  quoteVersion: number;
  approvedQuoteVersion: number | null;
  receivedAt: string | null;
  deliveredAt: string | null;
  technicianCode: string | null;
  vehicle: {
    vehicleUnitId: string;
    frameNumber: string;
    sku: string;
    productName: string;
    unitStatus: string;
  };
  warrantyRequest: {
    id: string;
    code: string;
    eligibilityStatus: string | null;
    eligibilityReason: string | null;
    approvalId: string | null;
    approvalStatus: string | null;
  } | null;
  parts: Array<{
    id: string;
    productId: string;
    sku: string;
    name: string;
    quantity: number;
    stockMovementId: string | null;
    costSnapshot: string | null;
    chargeParty: string | null;
  }>;
  partSummary: Array<{
    productId: string;
    sku: string;
    name: string;
    issuedQty: number;
    returnedQty: number;
    netQty: number;
    latestUnitCost: string | null;
  }>;
  partMovements: Array<{
    id: string;
    productId: string;
    sku: string;
    name: string;
    movementType: string;
    signedQty: number;
    unitCost: string | null;
    sourceLineId: string | null;
    occurredAt: string;
  }>;
  progress: Array<{
    id: string;
    status: string;
    note: string | null;
    actor: string | null;
    occurredAt: string;
    oldComponentSerial: string | null;
    newComponentSerial: string | null;
  }>;
  capabilities: {
    canManageRepair: boolean;
    canManageParts: boolean;
    canUpdateProgress: boolean;
  };
}

export const repairStatusLabels: Record<string, string> = {
  RECEIVED: 'Đã tiếp nhận',
  WAITING_APPROVAL: 'Chờ khách duyệt báo giá',
  IN_PROGRESS: 'Đang sửa chữa',
  QC_DONE: 'Đã kiểm tra QC',
  READY: 'Sẵn sàng bàn giao',
  DELIVERED: 'Đã bàn giao xe',
};

export function formatRepairDateTime(value: string | null | undefined): string {
  return formatWarrantyDateTime(value);
}

export function getRepairOptions() {
  return requestJson<RepairOptionsResponse>('/repairs/options');
}

export function listRepairs(page: number, status: string, search: string) {
  const params = new URLSearchParams({ page: String(page) });
  if (status) params.set('status', status);
  if (search) params.set('search', search);
  return requestJson<StaffRepairListResponse>(`/repairs?${params}`);
}

export function getRepairDetail(id: string) {
  return requestJson<RepairDetail>(`/repairs/${id}`);
}

export function createRepairTicket(
  body: {
    warrantyRequestId?: string;
    frameNumber?: string;
    isWarranty: boolean;
    diagnosis: string;
    intakeNote?: string;
    quotedCost?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    id: string;
    code: string;
    status: string;
    isWarranty: boolean;
    quoteVersion: number;
  }>('/repairs', {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function quoteRepairTicket(
  id: string,
  body: { quotedCost: string; diagnosis?: string },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    repairTicketId: string;
    code: string;
    status: string;
    quotedCost: string;
    quoteVersion: number;
  }>(`/repairs/${id}/quote`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function recordRepairConsent(
  id: string,
  body: { customerApprovalRef: string; expectedQuoteVersion?: number; note?: string },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    repairTicketId: string;
    code: string;
    status: string;
    quoteVersion: number;
    approvedQuoteVersion: number;
    customerApprovalRef: string;
    approvedAt: string;
  }>(`/repairs/${id}/consent`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function updateRepairStatus(
  id: string,
  body: {
    status: 'IN_PROGRESS' | 'QC_DONE' | 'READY' | 'DELIVERED';
    note?: string;
    oldComponentSerial?: string;
    newComponentSerial?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    repairTicketId: string;
    code: string;
    status: string;
    progressId: string;
  }>(`/repairs/${id}/status`, {
    method: 'PATCH',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function issueRepairPart(
  id: string,
  body: { productId: string; quantity: number; chargeParty?: 'STORE' | 'CUSTOMER' },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    repairTicketId: string;
    repairPartId: string;
    stockMovementId: string;
    productId: string;
    sku: string;
    name: string;
    quantity: number;
    unitCost: string;
    chargeParty: string;
    ticketTotalCost: string;
  }>(`/repairs/${id}/parts`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function returnRepairPart(
  id: string,
  body: { productId: string; quantity: number; note?: string },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    repairTicketId: string;
    repairPartId: string;
    stockMovementId: string;
    productId: string;
    sku: string;
    name: string;
    returnedQuantity: number;
    unitCost: string;
    netRemainingAfterReturn: number;
    ticketTotalCost: string;
  }>(`/repairs/${id}/parts/return`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function recordRepairProgress(
  id: string,
  body: {
    status: 'RECEIVED' | 'WAITING_APPROVAL' | 'IN_PROGRESS' | 'QC_DONE' | 'READY' | 'DELIVERED';
    note: string;
    oldComponentSerial?: string;
    newComponentSerial?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    progressId: string;
    repairTicketId: string;
    code: string;
    status: string;
    note: string;
    occurredAt: string;
  }>(`/repairs/${id}/progress`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}
