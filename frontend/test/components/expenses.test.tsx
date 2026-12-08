import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import type { AuthSession } from '../../src/features/auth/auth.api';
import ExpensesPage from '../../src/features/expenses/ExpensesPage';
import type {
  ExpenseDetailResponse,
  ExpenseListResponse,
  ExpensePeriodsResponse,
} from '../../src/features/expenses/expenses.api';
import { requestJson } from '../../src/services/http-client';

vi.mock('../../src/services/http-client', () => ({ requestJson: vi.fn() }));

const sampleList: ExpenseListResponse = {
  from: '2026-12-01',
  to: '2027-01-01',
  channel: 'ALL',
  page: 1,
  pageSize: 20,
  totalVouchers: 1,
  vouchers: [
    {
      id: '10',
      code: 'EXP-RENT001',
      expenseCategory: 'RENT',
      channelScope: 'SHARED',
      documentRef: 'HD-THUE-12',
      description: 'Thuê mặt bằng tháng 12',
      amount: '10000000.00',
      status: 'CONFIRMED',
      version: 1,
      correctionOfId: null,
      confirmedAt: '2026-12-01T02:00:00Z',
    },
  ],
  summary: {
    storageReady: true,
    status: 'PROVISIONAL',
    amount: '10000000.00',
    directOrAllocatedAmount: '10000000.00',
    onlineAmount: '4000000.00',
    posAmount: '6000000.00',
    unallocatedAmount: '0.00',
    closedMonthsComplete: false,
    hasProvisional: true,
    hasUnallocated: false,
    months: [],
    totalAllocations: 1,
    entries: [
      {
        allocationId: '50',
        expenseId: '10',
        expenseCode: 'EXP-RENT001',
        expenseCategory: 'RENT',
        channelScope: 'SHARED',
        documentRef: 'HD-THUE-12',
        description: 'Thuê mặt bằng tháng 12',
        expenseStatus: 'CONFIRMED',
        correctionOfId: null,
        serviceDate: '2026-12-05',
        periodMonth: '2026-12',
        scheduledAmount: '10000000.00',
        onlineAmount: '4000000.00',
        posAmount: '6000000.00',
        unallocatedAmount: '0.00',
        effectiveStatus: 'PROVISIONAL',
        periodClosed: false,
      },
    ],
  },
};

const samplePeriods: ExpensePeriodsResponse = {
  from: '2026-12-01',
  to: '2027-01-01',
  periods: [
    {
      id: '1',
      periodMonth: '2026-12',
      status: 'OPEN',
      onlineSale: '40000000.00',
      posSale: '60000000.00',
      totalExpense: '10000000.00',
      version: 2,
      closedAt: null,
    },
  ],
};

const sampleDetail: ExpenseDetailResponse = {
  id: '10',
  code: 'EXP-RENT001',
  sourceType: 'ACCOUNTING_VOUCHER',
  sourceId: '1',
  sourceLine: 'MAIN',
  expenseCategory: 'RENT',
  channelScope: 'SHARED',
  documentRef: 'HD-THUE-12',
  evidenceUrl: null,
  description: 'Thuê mặt bằng tháng 12',
  amount: '10000000.00',
  status: 'CONFIRMED',
  version: 1,
  correctionOfId: null,
  createdBy: '5',
  confirmedBy: '5',
  confirmedByUsername: 'demo_accountant',
  confirmedAt: '2026-12-01T02:00:00Z',
  allocations: [
    {
      id: '50',
      lineNo: 1,
      serviceDate: '2026-12-05',
      periodMonth: '2026-12',
      scheduledAmount: '10000000.00',
      onlineAmount: '4000000.00',
      posAmount: '6000000.00',
      unallocatedAmount: '0.00',
      allocationStatus: 'PROVISIONAL',
      periodStatus: 'OPEN',
      version: 1,
    },
  ],
  adjustments: [],
};

function makeSession(permissions: string[]): AuthSession {
  return {
    user: { id: '5', username: 'demo_accountant', roleId: '6' },
    sessionScope: 'FULL',
    permissions,
    csrfToken: 'csrf-token-5b',
    expiresAt: '2026-12-09T00:00:00Z',
  };
}

function mount(permissions: string[] = ['UC41']) {
  return render(
    <MemoryRouter initialEntries={['/management/expenses']}>
      <Routes>
        <Route element={<Outlet context={makeSession(permissions)} />}>
          <Route path="/management/expenses" element={<ExpensesPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(requestJson).mockReset();
  vi.mocked(requestJson).mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith('/expenses/periods?') || endpoint === '/expenses/periods') {
      return samplePeriods;
    }
    if (endpoint.startsWith('/expenses/10')) {
      return sampleDetail;
    }
    return sampleList;
  });
});

it('Accountant sees KPI summary, validates schedule sum, preserves idempotency key on retry, adjusts & closes period', async () => {
  const user = userEvent.setup();
  mount(['UC41']);

  await screen.findByText('10 000 000.00 VND', { selector: 'dd' });
  expect(screen.getByText('4 000 000.00 VND', { selector: 'dd' })).toBeTruthy();
  expect(screen.getByText('6 000 000.00 VND', { selector: 'dd' })).toBeTruthy();

  // Fill form with mismatched schedule sum first -> blocks before calling POST
  await user.type(screen.getByLabelText('Số hiệu chứng từ'), 'HD-DIEN-12');
  await user.type(screen.getByLabelText('Tổng tiền chứng từ (VND)'), '500.00');
  await user.type(screen.getByLabelText('Diễn giải chi phí'), 'Chi phí điện văn phòng tháng 12');
  await user.type(screen.getByLabelText('Số tiền kỳ (VND)'), '400.00');
  await user.click(screen.getByRole('button', { name: 'Xác nhận chứng từ' }));
  const mismatchAlert = await screen.findByRole('alert');
  expect(mismatchAlert.textContent).toContain('chưa khớp tổng chứng từ');

  // Fix line to 500.00 and fail first server call, then retry -> exact same Idempotency-Key!
  await user.clear(screen.getByLabelText('Số tiền kỳ (VND)'));
  await user.type(screen.getByLabelText('Số tiền kỳ (VND)'), '500.00');

  vi.mocked(requestJson).mockImplementationOnce(async () => {
    throw new Error('Mất kết nối tạm thời');
  });
  await user.click(screen.getByRole('button', { name: 'Xác nhận chứng từ' }));
  await screen.findByText('Mất kết nối tạm thời');

  const firstPostCall = vi
    .mocked(requestJson)
    .mock.calls.find(([url, init]) => url === '/expenses' && init?.method === 'POST');
  const firstKey = (firstPostCall?.[1]?.headers as Record<string, string>)['idempotency-key'];
  expect(firstKey).toBeTruthy();

  vi.mocked(requestJson).mockImplementationOnce(async () => ({
    ...sampleDetail,
    code: 'EXP-NEW500',
    amount: '500.00',
  }));
  await user.click(screen.getByRole('button', { name: 'Xác nhận chứng từ' }));
  await screen.findByText(/Đã xác nhận chứng từ chi phí EXP-NEW500/);

  const secondPostCall = vi
    .mocked(requestJson)
    .mock.calls.filter(([url, init]) => url === '/expenses' && init?.method === 'POST')[1];
  expect((secondPostCall?.[1]?.headers as Record<string, string>)['idempotency-key']).toBe(
    firstKey,
  );
  expect((secondPostCall?.[1]?.headers as Record<string, string>)['x-csrf-token']).toBe(
    'csrf-token-5b',
  );

  // Open detail and post negative adjustment
  await user.click(screen.getByRole('button', { name: 'Xem / Điều chỉnh' }));
  await screen.findByText(/Lập bút toán điều chỉnh sang kỳ đang OPEN/);
  await user.type(screen.getByLabelText(/Số tiền điều chỉnh \(có thể âm\)/), '-50.00');
  await user.type(screen.getByLabelText('Lý do điều chỉnh'), 'Giảm chi phí kỳ mở theo đối soát');
  await user.type(screen.getByLabelText('Số tiền điều chỉnh kỳ'), '-50.00');

  vi.mocked(requestJson).mockImplementationOnce(async () => ({
    ...sampleDetail,
    id: '11',
    code: 'EXPA-001',
    amount: '-50.00',
  }));
  await user.click(screen.getByRole('button', { name: 'Ghi bút toán điều chỉnh' }));
  await screen.findByText(/Đã lập bút toán điều chỉnh EXPA-001/);

  // Close period
  vi.mocked(requestJson).mockImplementationOnce(async () => ({
    periodMonth: '2026-12',
    status: 'CLOSED',
    version: 3,
    totalExpense: '10000000.00',
    onlineSale: '40000000.00',
    posSale: '60000000.00',
    closedAt: '2026-12-31T23:59:00Z',
  }));
  await user.click(screen.getByRole('button', { name: 'Chốt kỳ 2026-12' }));
  await screen.findByText(/Đã chốt kỳ chi phí 2026-12/);
});

it('Owner with UC59 without UC41 sees read-only projection without write controls and clears stale data on error', async () => {
  mount(['UC59']);
  await screen.findByText('EXP-RENT001 (v1)');
  expect(screen.queryByRole('button', { name: 'Xác nhận chứng từ' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Chốt kỳ 2026-12' })).toBeNull();
  expect(screen.getByText('Kỳ mở (chỉ Kế toán chốt)')).toBeTruthy();

  vi.mocked(requestJson).mockRejectedValue(new Error('Không có quyền truy cập chi phí'));
  await userEvent.click(screen.getByRole('button', { name: 'Tải lại' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Không có quyền'));
  expect(screen.queryByText('EXP-RENT001 (v1)')).toBeNull();
});
