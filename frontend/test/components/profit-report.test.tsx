import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import type { AuthSession } from '../../src/features/auth/auth.api';
import ProfitReportPage from '../../src/features/reporting/ProfitReportPage';
import type { ProfitReport } from '../../src/features/reporting/profit-report.api';
import { requestJson } from '../../src/services/http-client';

vi.mock('../../src/services/http-client', () => ({ requestJson: vi.fn() }));

const sampleProfit: ProfitReport = {
  at: '2026-12-08T04:00:00Z',
  timezone: 'Asia/Ho_Chi_Minh',
  from: '2026-12-01',
  to: '2027-01-01',
  channel: 'ALL',
  page: 1,
  costPage: 1,
  pageSize: 20,
  basis: 'ACCRUAL_SNAPSHOT_NOT_CASH',
  revenueTotal: 1,
  revenueEntries: [
    {
      type: 'SALE',
      id: '10',
      orderId: '10',
      code: 'PROFIT-TEST',
      channel: 'ONLINE',
      at: '2026-12-02T00:00:00Z',
      amount: '9999999999999999.99',
      vat: '0.00',
      valid: true,
    },
  ],
  costTotal: 1,
  costEntries: [
    {
      type: 'SALE',
      id: '10',
      orderId: '10',
      code: 'PROFIT-TEST',
      channel: 'ONLINE',
      at: '2026-12-02T00:00:00Z',
      amount: '5000000000000000.00',
      valid: true,
    },
  ],
  channels: [
    {
      channel: 'ONLINE',
      salesRevenue: '9999999999999999.99',
      returnsRevenue: '0.00',
      netRevenue: '9999999999999999.99',
      vat: '0.00',
      shipping: '0.00',
      delivered: 1,
      placed: 1,
      soldCogs: '5000000000000000.00',
      reversedCogs: '0.00',
      netCogs: '5000000000000000.00',
      revenueIssues: 0,
      costIssues: 0,
      issues: 0,
      grossComplete: true,
      grossProfit: '4999999999999999.99',
      knownValidGrossProfit: '4999999999999999.99',
      grossMarginPct: '50.00',
      grossMarginStatus: 'OK',
    },
  ],
  totals: {
    salesRevenue: '9999999999999999.99',
    returnsRevenue: '0.00',
    netRevenue: '9999999999999999.99',
    soldCogs: '5000000000000000.00',
    reversedCogs: '0.00',
    netCogs: '5000000000000000.00',
    delivered: 1,
    placed: 1,
    revenueIssues: 0,
    costIssues: 0,
  },
  grossComplete: true,
  grossProfit: {
    status: 'COMPLETE',
    amount: '4999999999999999.99',
    knownValidAmount: '4999999999999999.99',
  },
  grossMargin: {
    status: 'OK',
    percentage: '50.00',
    nonPositiveRevenue: false,
  },
  operatingExpenses: { status: 'STORAGE_REVIEW_REQUIRED', amount: null },
  operatingProfit: { status: 'INCOMPLETE_EXPENSES', amount: null },
  operatingMargin: { status: 'INCOMPLETE_EXPENSES', percentage: null },
  diagnostics: {
    timing: { sales: 0, returns: 0 },
    viewDiagnostics: { mismatchedSales: 0 },
    posting: { payments: 0, refunds: 0, orphans: 0 },
  },
  complete: false,
};

function makeSession(permissions: string[]): AuthSession {
  return {
    user: { id: '7', username: 'demo_owner', roleId: '8' },
    sessionScope: 'FULL',
    permissions,
    csrfToken: 'csrf',
    expiresAt: '2026-12-09T00:00:00Z',
  };
}

function mount(permissions: string[] = ['UC59']) {
  return render(
    <MemoryRouter initialEntries={['/management/reports/profit']}>
      <Routes>
        <Route element={<Outlet context={makeSession(permissions)} />}>
          <Route path="/management/reports/profit" element={<ProfitReportPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(requestJson).mockResolvedValue(sampleProfit);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('displays exact gross profit/margin while keeping operating expense and profit unavailable', async () => {
  mount(['UC59']);

  await screen.findByText('4 999 999 999 999 999.99 VND', { selector: 'dd' });
  expect(screen.getByText('9 999 999 999 999 999.99 VND', { selector: 'dd' })).toBeTruthy();
  expect(screen.getByText('5 000 000 000 000 000.00 VND', { selector: 'dd' })).toBeTruthy();
  expect(screen.getByText('50.00%', { selector: 'dd' })).toBeTruthy();
  expect(
    screen.getByText('Chi phí vận hành: Chưa xác định. Lợi nhuận hoạt động: Chưa xác định.'),
  ).toBeTruthy();

  // UC59 without UC45 hides export card.
  expect(screen.queryByRole('button', { name: 'Tải Excel' })).toBeNull();
});

it('renders N/A margin for non-positive revenue and hides complete gross profit when COGS is incomplete', async () => {
  vi.mocked(requestJson).mockResolvedValueOnce({
    ...sampleProfit,
    channels: [
      {
        ...sampleProfit.channels[0],
        netRevenue: '-20.00',
        netCogs: '-61.50',
        grossProfit: '41.50',
        grossMarginPct: null,
        grossMarginStatus: 'NOT_APPLICABLE',
      },
    ],
    totals: { ...sampleProfit.totals, netRevenue: '-20.00', netCogs: '-61.50' },
    grossProfit: { status: 'COMPLETE', amount: '41.50', knownValidAmount: '41.50' },
    grossMargin: { status: 'NOT_APPLICABLE', percentage: null, nonPositiveRevenue: true },
  });

  mount(['UC59']);
  await screen.findByText('41.50 VND', { selector: 'dd' });
  expect(
    screen.getByText('N/A (doanh thu thuần <= 0)', { selector: 'dd' }),
  ).toBeTruthy();

  vi.mocked(requestJson).mockResolvedValueOnce({
    ...sampleProfit,
    grossComplete: false,
    totals: { ...sampleProfit.totals, costIssues: 1 },
    grossProfit: { status: 'INCOMPLETE', amount: null, knownValidAmount: '4999999999999999.99' },
    grossMargin: { status: 'INCOMPLETE', percentage: null, nonPositiveRevenue: false },
    costEntries: [{ ...sampleProfit.costEntries[0], amount: null, valid: false }],
  });

  await userEvent.click(screen.getByRole('button', { name: 'Tải lại' }));
  await screen.findByText(/Lợi nhuận gộp chính thức giữ trạng thái Chưa xác định/);
  expect(screen.getByText('Chưa xác định · Cần đối soát')).toBeTruthy();
});

it('retains filters on error/retry, separates costPage from page, and downloads UC45 profit export when permitted', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response('xlsx bytes', {
        headers: {
          'content-type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
      }),
    ),
  );
  const createUrl = vi.fn().mockReturnValue('blob:profit');
  const revokeUrl = vi.fn();
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl }));
  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  vi.mocked(requestJson).mockResolvedValue({ ...sampleProfit, costTotal: 41 });
  mount(['UC59', 'UC45']);

  await screen.findByText('4 999 999 999 999 999.99 VND', { selector: 'dd' });
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Tải Excel' }));
  await screen.findByText(/Đã tải XLSX/);
  expect(fetch).toHaveBeenCalledWith(
    '/api/reports/profit/export?format=xlsx&from=2026-12-01&to=2027-01-01&channel=ALL',
    expect.objectContaining({ credentials: 'include' }),
  );
  await waitFor(() => expect(revokeUrl).toHaveBeenCalledWith('blob:profit'), { timeout: 2000 });
  clickSpy.mockRestore();

  const costNav = screen.getByRole('navigation', { name: 'Phân trang giá vốn lợi nhuận' });
  await user.click(costNav.querySelectorAll('button')[1]);
  await waitFor(() =>
    expect(vi.mocked(requestJson).mock.lastCall?.[0]).toContain('costPage=2'),
  );
  expect(vi.mocked(requestJson).mock.lastCall?.[0]).not.toContain('page=2');

  vi.mocked(requestJson).mockRejectedValueOnce(new Error('Bạn không có quyền xem lợi nhuận.'));
  await user.selectOptions(screen.getByLabelText('Kênh bán'), 'POS');
  await user.click(screen.getByRole('button', { name: 'Xem lợi nhuận' }));
  await screen.findByRole('alert');
  expect(screen.queryByText('4 999 999 999 999 999.99 VND', { selector: 'dd' })).toBeNull();
  expect((screen.getByLabelText('Kênh bán') as HTMLSelectElement).value).toBe('POS');
});

it('displays confirmed provisional and closed operating expenses, operating profit/margin, unallocated notice and expensePage', async () => {
  vi.mocked(requestJson).mockResolvedValueOnce({
    ...sampleProfit,
    expensePage: 1,
    operatingExpenses: {
      storageReady: true,
      status: 'PROVISIONAL',
      amount: '1000.00',
      directOrAllocatedAmount: '1000.00',
      onlineAmount: '600.00',
      posAmount: '400.00',
      unallocatedAmount: '200.00',
      closedMonthsComplete: false,
      hasProvisional: true,
      hasUnallocated: true,
      months: [],
      totalAllocations: 24,
      entries: [
        {
          allocationId: '1',
          expenseId: '10',
          expenseCode: 'EXP-100',
          expenseCategory: 'RENT',
          channelScope: 'SHARED',
          documentRef: 'HD-100',
          description: 'Thuê kho',
          expenseStatus: 'CONFIRMED',
          correctionOfId: null,
          serviceDate: '2026-12-01',
          periodMonth: '2026-12',
          scheduledAmount: '1200.00',
          onlineAmount: '600.00',
          posAmount: '400.00',
          unallocatedAmount: '200.00',
          effectiveStatus: 'PROVISIONAL',
          periodClosed: false,
        },
      ],
    },
    operatingProfit: { status: 'PROVISIONAL', amount: '4999999999998999.99' },
    operatingMargin: { status: 'PROVISIONAL', percentage: '49.99' },
    complete: false,
  });

  mount(['UC59']);
  await screen.findByText('1 000.00 VND (tạm tính)', { selector: 'dd' });
  expect(screen.getByText('4 999 999 999 998 999.99 VND (tạm tính)', { selector: 'dd' })).toBeTruthy();
  expect(screen.getByText('49.99% (tạm tính)', { selector: 'dd' })).toBeTruthy();
  expect(screen.getByText(/200.00 VND chi phí dùng chung/)).toBeTruthy();
  expect(screen.getByText(/EXP-100 · SHARED/)).toBeTruthy();

  const expNav = screen.getByRole('navigation', { name: 'Phân trang chi phí lợi nhuận' });
  await userEvent.click(expNav.querySelectorAll('button')[1]);
  await waitFor(() =>
    expect(vi.mocked(requestJson).mock.lastCall?.[0]).toContain('expensePage=2'),
  );
});
