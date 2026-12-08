import { requestJson } from '../../services/http-client';

export const EXPENSE_CATEGORIES = [
  'RENT',
  'SALARY',
  'UTILITIES',
  'SOFTWARE',
  'MAINTENANCE',
  'MARKETING',
  'OTHER',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  RENT: 'Thuê mặt bằng / kho',
  SALARY: 'Lương & nhân sự',
  UTILITIES: 'Điện nước / internet',
  SOFTWARE: 'Phần mềm / hạ tầng số',
  MAINTENANCE: 'Bảo trì cửa hàng',
  MARKETING: 'Quảng cáo & truyền thông',
  OTHER: 'Chi phí vận hành khác',
};

export const EXPENSE_CHANNEL_SCOPES = ['SHARED', 'ONLINE', 'POS'] as const;
export type ExpenseChannelScope = (typeof EXPENSE_CHANNEL_SCOPES)[number];

export interface ExpenseScheduleProjection {
  allocationId: string;
  expenseId: string;
  expenseCode: string;
  expenseCategory: string;
  channelScope: ExpenseChannelScope;
  documentRef: string;
  description: string;
  expenseStatus: string;
  correctionOfId: string | null;
  serviceDate: string;
  periodMonth: string;
  scheduledAmount: string;
  onlineAmount: string;
  posAmount: string;
  unallocatedAmount: string;
  effectiveStatus: 'PROVISIONAL' | 'UNALLOCATED' | 'FROZEN';
  periodClosed: boolean;
}

export interface ExpensePeriodMonthSummary {
  id?: string | null;
  periodMonth: string;
  status: 'OPEN' | 'CLOSED';
  onlineSale: string;
  posSale: string;
  totalExpense: string;
  version: number;
  closedAt: string | null;
}

export interface ExpensePeriodProjection {
  storageReady: boolean;
  status:
    | 'STORAGE_REVIEW_REQUIRED'
    | 'OPEN_PERIOD_UNCLOSED'
    | 'PROVISIONAL'
    | 'PROVISIONAL_UNALLOCATED'
    | 'COMPLETE';
  amount: string | null;
  directOrAllocatedAmount: string | null;
  onlineAmount: string | null;
  posAmount: string | null;
  unallocatedAmount: string | null;
  closedMonthsComplete: boolean;
  hasProvisional: boolean;
  hasUnallocated: boolean;
  months: ExpensePeriodMonthSummary[];
  totalAllocations: number;
  entries: ExpenseScheduleProjection[];
}

export interface ExpenseVoucherRow {
  id: string;
  code: string;
  expenseCategory: string;
  channelScope: ExpenseChannelScope;
  documentRef: string;
  description: string;
  amount: string;
  status: string;
  version: number;
  correctionOfId: string | null;
  confirmedAt: string;
}

export interface ExpenseListResponse {
  from: string;
  to: string;
  channel: string;
  page: number;
  pageSize: number;
  totalVouchers: number;
  vouchers: ExpenseVoucherRow[];
  summary: ExpensePeriodProjection;
}

export interface ExpensePeriodsResponse {
  from: string;
  to: string;
  periods: ExpensePeriodMonthSummary[];
}

export interface ExpenseDetailResponse {
  id: string;
  code: string;
  sourceType: string;
  sourceId: string;
  sourceLine: string;
  expenseCategory: string;
  channelScope: ExpenseChannelScope;
  documentRef: string;
  evidenceUrl: string | null;
  description: string;
  amount: string;
  status: string;
  version: number;
  correctionOfId: string | null;
  createdBy: string;
  confirmedBy: string;
  confirmedByUsername: string;
  confirmedAt: string;
  allocations: Array<{
    id: string;
    lineNo: number;
    serviceDate: string;
    periodMonth: string;
    scheduledAmount: string;
    onlineAmount: string;
    posAmount: string;
    unallocatedAmount: string;
    allocationStatus: 'PROVISIONAL' | 'UNALLOCATED' | 'FROZEN';
    periodStatus: 'OPEN' | 'CLOSED';
    version: number;
  }>;
  adjustments: Array<{
    id: string;
    code: string;
    amount: string;
    documentRef: string;
    description: string;
    confirmedAt: string;
  }>;
}

export interface ScheduleLineInput {
  serviceDate: string;
  amount: string;
}

export interface ConfirmExpensePayload {
  sourceType: string;
  sourceId?: string;
  sourceLine?: string;
  expenseCategory: ExpenseCategory;
  channelScope: ExpenseChannelScope;
  documentRef: string;
  evidenceUrl?: string;
  description: string;
  amount: string;
  schedule: ScheduleLineInput[];
}

export interface AdjustExpensePayload {
  expectedVersion: number;
  channelScope?: ExpenseChannelScope;
  documentRef: string;
  evidenceUrl?: string;
  description: string;
  amount: string;
  schedule: ScheduleLineInput[];
}

export function listExpenses(query: string): Promise<ExpenseListResponse> {
  const qs = query ? `?${query}` : '';
  return requestJson<ExpenseListResponse>(`/expenses${qs}`);
}

export function getExpensePeriods(query: string): Promise<ExpensePeriodsResponse> {
  const qs = query ? `?${query}` : '';
  return requestJson<ExpensePeriodsResponse>(`/expenses/periods${qs}`);
}

export function getExpenseDetail(id: string): Promise<ExpenseDetailResponse> {
  return requestJson<ExpenseDetailResponse>(`/expenses/${id}`);
}

export function confirmExpense(
  csrfToken: string,
  idempotencyKey: string,
  body: ConfirmExpensePayload,
): Promise<ExpenseDetailResponse> {
  return requestJson<ExpenseDetailResponse>('/expenses', {
    method: 'POST',
    headers: {
      'x-csrf-token': csrfToken,
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function createExpenseAdjustment(
  expenseId: string,
  csrfToken: string,
  idempotencyKey: string,
  body: AdjustExpensePayload,
): Promise<ExpenseDetailResponse> {
  return requestJson<ExpenseDetailResponse>(`/expenses/${expenseId}/adjustments`, {
    method: 'POST',
    headers: {
      'x-csrf-token': csrfToken,
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify(body),
  });
}

export function closeExpensePeriod(
  month: string,
  csrfToken: string,
  idempotencyKey: string,
  expectedVersion: number,
): Promise<ExpensePeriodMonthSummary> {
  return requestJson<ExpensePeriodMonthSummary>(`/expenses/periods/${month}/close`, {
    method: 'POST',
    headers: {
      'x-csrf-token': csrfToken,
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify({ expectedVersion }),
  });
}
