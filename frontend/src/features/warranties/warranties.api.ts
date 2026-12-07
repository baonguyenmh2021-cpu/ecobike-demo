import { requestJson } from '../../services/http-client';

export interface CustomerWarrantyItem {
  id: string;
  vehicleUnitId: string;
  frameNumber: string;
  sku: string;
  productName: string;
  policyVersion: string;
  startDate: string;
  endDate: string;
  batteryWarrantyEnd: string | null;
  motorWarrantyEnd: string | null;
  status: string;
  orderCode: string | null;
}

export interface CustomerWarrantyRequestSummary {
  id: string;
  code: string;
  vehicleUnitId: string;
  frameNumber: string;
  status: string;
  eligibilityStatus: string | null;
  description: string;
  receivedAt: string | null;
}

export interface MyWarrantiesResponse {
  warranties: CustomerWarrantyItem[];
  requests: CustomerWarrantyRequestSummary[];
}

export interface PublicWarrantyLookup {
  vehicle: {
    vehicleUnitId: string;
    frameNumber: string;
    sku: string;
    productName: string;
    unitStatus: string;
    orderCode: string | null;
  };
  warranty: {
    id: string;
    policyVersion: string;
    status: string;
    startDate: string;
    endDate: string;
    batteryWarrantyEnd: string | null;
    motorWarrantyEnd: string | null;
    vehicleActive: boolean;
    batteryActive: boolean;
    motorActive: boolean;
  } | null;
  policySnapshot: {
    versionCode: string;
    vehicleMonths: number;
    batteryMonths: number | null;
    motorMonths: number | null;
    terms: string;
    maintenanceSchedule: string | null;
  } | null;
  warrantyActionToken: string | null;
  warrantyRequests: Array<{
    id: string;
    code: string;
    status: string;
    eligibilityStatus: string | null;
    description: string;
    receivedAt: string | null;
  }>;
  repairTickets: Array<{
    id: string;
    code: string;
    warrantyRequestId: string | null;
    isWarranty: boolean;
    status: string;
    receivedAt: string | null;
    deliveredAt: string | null;
    progress: Array<{
      status: string;
      note: string | null;
      occurredAt: string;
    }>;
  }>;
}

export interface StaffWarrantyRequestSummary {
  id: string;
  code: string;
  warrantyId: string | null;
  vehicleUnitId: string;
  frameNumber: string;
  sku: string;
  productName: string;
  status: string;
  eligibilityStatus: string | null;
  description: string;
  receivedAt: string | null;
  policyVersion: string | null;
  endDate: string | null;
  approvalId: string | null;
  approvalStatus: string | null;
}

export interface StaffWarrantyListResponse {
  page: number;
  pageSize: number;
  total: number;
  requests: StaffWarrantyRequestSummary[];
  capabilities: {
    canReceive: boolean;
    canAssess: boolean;
    canRepair: boolean;
    canDecideException: boolean;
  };
}

export interface CoverageEvaluationBranch {
  hasPolicy: boolean;
  statusActive: boolean;
  withinTerm: boolean;
  coverageEndDate: string | null;
  checkDate: string;
}

export interface StaffWarrantyDetail {
  id: string;
  code: string;
  status: string;
  eligibilityStatus: string | null;
  eligibilityReason: string | null;
  examinedBy: string | null;
  approvalId: string | null;
  description: string;
  evidenceUrl: string | null;
  receivedAt: string | null;
  vehicle: {
    id: string;
    product_id: string;
    frame_number: string;
    sku: string;
    name: string;
    status: string;
  };
  warranty: {
    id: string;
    policyVersion: string;
    status: string;
    startDate: string;
    endDate: string;
    batteryWarrantyEnd: string | null;
    motorWarrantyEnd: string | null;
    terms: string;
    maintenanceSchedule: string | null;
  } | null;
  coverageEvaluation: {
    vehicle: CoverageEvaluationBranch;
    battery: CoverageEvaluationBranch;
    motor: CoverageEvaluationBranch;
  };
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
  repairTickets: Array<{
    id: string;
    code: string;
    status: string;
    isWarranty: boolean;
  }>;
  audits: Array<{
    id: string;
    action: string;
    actor: string | null;
    occurredAt: string;
    detail: Record<string, unknown> | null;
  }>;
  capabilities: {
    canReceive: boolean;
    canAssess: boolean;
    canRepair: boolean;
    canDecideException: boolean;
  };
}

export function requestWarrantyGuestChallenge(body: {
  frameNumber?: string;
  orderCode?: string;
  email: string;
}) {
  return requestJson<{ status: string }>('/warranties/guest/challenge', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function verifyWarrantyGuestOtp(body: {
  frameNumber?: string;
  orderCode?: string;
  email: string;
  otp: string;
}) {
  return requestJson<{ status: string; frameNumber: string }>('/warranties/guest/verify', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function getMyWarranties() {
  return requestJson<MyWarrantiesResponse>('/warranties/my');
}

export function lookupWarrantyByFrame(frameNumber: string) {
  const params = new URLSearchParams({ frameNumber: frameNumber.trim() });
  return requestJson<PublicWarrantyLookup>(`/warranties/lookup?${params}`);
}

export function lookupWarrantyById(id: string) {
  return requestJson<PublicWarrantyLookup>(`/warranties/${id}`);
}

export function createPublicWarrantyRequest(
  body: {
    vehicleUnitId?: string;
    frameNumber?: string;
    description: string;
    evidenceUrl?: string;
    verified?: boolean;
  },
  proofToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    id: string;
    code: string;
    warrantyId: string | null;
    vehicleUnitId: string;
    frameNumber: string;
    status: string;
  }>('/warranty-requests', {
    method: 'POST',
    headers: {
      'X-CSRF-Token': proofToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function listStaffWarrantyRequests(page: number, status: string, search: string) {
  const params = new URLSearchParams({ page: String(page) });
  if (status) params.set('status', status);
  if (search) params.set('search', search);
  return requestJson<StaffWarrantyListResponse>(`/staff/warranty-requests?${params}`);
}

export function getStaffWarrantyRequestDetail(id: string) {
  return requestJson<StaffWarrantyDetail>(`/staff/warranty-requests/${id}`);
}

export function createStaffWarrantyRequest(
  body: {
    vehicleUnitId?: string;
    frameNumber?: string;
    description: string;
    evidenceUrl?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    id: string;
    code: string;
    warrantyId: string | null;
    vehicleUnitId: string;
    frameNumber: string;
    status: string;
  }>('/staff/warranty-requests', {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function receiveWarrantyRequest(
  id: string,
  body: {
    verified: boolean;
    frameNumber?: string;
    condition: string;
    accessoriesNote?: string;
    evidenceUrl?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    warrantyRequestId: string;
    code: string;
    status: string;
    receivedAt: string;
  }>(`/warranty-requests/${id}/receive`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function assessWarrantyRequest(
  id: string,
  body: {
    eligible: boolean;
    componentScope: 'VEHICLE' | 'BATTERY' | 'MOTOR' | 'OTHER';
    evidence: string;
    reason: string;
    evidenceUrl?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    warrantyRequestId: string;
    code: string;
    status: string;
    eligibilityStatus: string;
    componentScope: string;
  }>(`/warranty-requests/${id}/assessment`, {
    method: 'PATCH',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function escalateWarrantyException(
  id: string,
  body: {
    reason: string;
    estimatedCost?: string;
    costResponsibility?: 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT';
    evidenceUrl?: string;
  },
  csrfToken: string,
  idempotencyKey: string,
) {
  return requestJson<{
    warrantyRequestId: string;
    code: string;
    approvalId: string;
    approvalType: string;
    status: string;
  }>(`/warranty-requests/${id}/exception`, {
    method: 'POST',
    headers: {
      'X-CSRF-Token': csrfToken,
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function formatWarrantyDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export const warrantyStatusLabels: Record<string, string> = {
  ACTIVE: 'Đang hiệu lực',
  VOID: 'Đã hủy hiệu lực',
  EXPIRED: 'Hết hạn',
};

export const warrantyRequestStatusLabels: Record<string, string> = {
  SUBMITTED: 'Đã gửi yêu cầu',
  RECEIVED: 'Đã tiếp nhận xe',
  ASSESSED: 'Đã đánh giá kỹ thuật',
  APPROVED: 'Đã phê duyệt',
  REJECTED: 'Từ chối',
};

export const eligibilityLabels: Record<string, string> = {
  ELIGIBLE: 'Đủ điều kiện bảo hành',
  INELIGIBLE: 'Ngoài điều kiện bảo hành',
};

export const responsibilityLabels: Record<string, string> = {
  STORE_ABSORBED: 'Cửa hàng chịu chi phí',
  CUSTOMER_SHARED: 'Khách hàng đồng chi trả',
  MANUFACTURER_DEFECT: 'Lỗi nhà sản xuất',
};
