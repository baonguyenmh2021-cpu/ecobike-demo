import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import type { AuthSession } from '../../src/features/auth/auth.api';
import OwnerDashboardPage from '../../src/features/dashboard/OwnerDashboardPage';
import { requestJson } from '../../src/services/http-client';
import { countOwnerAccess } from '../../src/features/stock-counts/stock-count-approvals.api';
import { staffApprovalAccess } from '../../src/features/users/staff-approvals.api';

vi.mock('../../src/services/http-client', () => ({ requestJson: vi.fn() }));
vi.mock('../../src/features/stock-counts/stock-count-approvals.api', () => ({
  countOwnerAccess: vi.fn(),
}));
vi.mock('../../src/features/users/staff-approvals.api', () => ({
  staffApprovalAccess: vi.fn(),
}));

const sampleDashboard = {
  asOf: '2026-12-08T03:00:00Z',
  timezone: 'Asia/Ho_Chi_Minh',
  from: '2026-12-01',
  to: '2027-01-01',
  channel: 'ALL',
  requested: ['revenue', 'cash', 'inventory', 'approvals'],
  kpis: {
    revenue: {
      status: 'OK',
      basis: 'PERIOD',
      asOf: '2026-12-08T03:00:00Z',
      from: '2026-12-01',
      to: '2027-01-01',
      timezone: 'Asia/Ho_Chi_Minh',
      channel: 'ALL',
      source: { code: 'REVENUE_EVENTS', tables: ['orders', 'order_items', 'return_requests'] },
      complete: true,
      timing: { sales: 0, returns: 0 },
      mismatchedSales: 0,
      total: {
        sales: '10000000000000000.00',
        returns: '1000000.00',
        net: '9999999999000000.00',
        delivered: 3,
      },
      channels: [
        { channel: 'ONLINE', sales: '10000000000000000.00', returns: '1000000.00', net: '9999999999000000.00', delivered: 3, issues: 0 },
      ],
    },
    cash: {
      status: 'OK',
      basis: 'PERIOD',
      scope: 'ORDER_PAYMENTS_AND_REFUNDS',
      asOf: '2026-12-08T03:00:00Z',
      from: '2026-12-01',
      to: '2027-01-01',
      timezone: 'Asia/Ho_Chi_Minh',
      channel: 'ALL',
      source: { code: 'POSTED_CASH', tables: ['cash_transactions', 'payments', 'refunds'] },
      complete: true,
      unposted: { payments: 0, refunds: 0, orphans: 0 },
      total: {
        collected: '50000000.00',
        refunded: '1000000.00',
        net: '49000000.00',
      },
      channels: [
        { channel: 'ONLINE', collected: '50000000.00', refunded: '1000000.00', net: '49000000.00' },
      ],
    },
    inventory: {
      status: 'OK',
      basis: 'CURRENT',
      asOf: '2026-12-08T03:00:00Z',
      periodFiltered: false,
      channelFiltered: false,
      source: { code: 'INVENTORIES', tables: ['inventories', 'products'] },
      complete: true,
      missingInventorySkus: 0,
      total: { skus: 12, available: '45', lowSkus: 2 },
      kinds: [
        { kind: 'VEHICLE', skus: 5, onHand: '20', reserved: '3', quarantine: '2', available: '15', lowSkus: 1 },
        { kind: 'ACCESSORY', skus: 7, onHand: '35', reserved: '5', quarantine: '0', available: '30', lowSkus: 1 },
      ],
    },
    approvals: {
      status: 'OK',
      basis: 'CURRENT',
      asOf: '2026-12-08T03:00:00Z',
      periodFiltered: false,
      channelFiltered: false,
      source: { code: 'APPROVAL_REQUESTS', tables: ['approval_requests'] },
      complete: true,
      total: { pending: 5, expired: 1 },
      types: [
        { type: 'DISCOUNT_EXCEPTION', pending: 2, expired: 1, oldestAt: '2026-12-05T00:00:00Z' },
        { type: 'PURCHASE_ORDER', pending: 3, expired: 0, oldestAt: '2026-12-06T00:00:00Z' },
      ],
    },
  },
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

function mount(permissions: string[] = ['UC54', 'UC55', 'UC56', 'UC57', 'UC58']) {
  return render(
    <MemoryRouter initialEntries={['/management/dashboard']}>
      <Routes>
        <Route element={<Outlet context={makeSession(permissions)} />}>
          <Route path="/management/dashboard" element={<OwnerDashboardPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(countOwnerAccess).mockResolvedValue({ canDecide: true, canConfirmCost: false });
  vi.mocked(staffApprovalAccess).mockResolvedValue({ canDecide: true, canPropose: false });
  vi.mocked(requestJson).mockResolvedValue(sampleDashboard);
});

it('renders exact big numbers, sources, and only permitted links without default Manager links', async () => {
  mount(['UC54', 'UC55', 'UC56', 'UC57', 'UC58']);

  await screen.findByText('9 999 999 999 000 000.00 VND');
  expect(screen.getByText('49 000 000.00 VND')).toBeTruthy();
  expect(screen.getByText('45 sản phẩm khả dụng')).toBeTruthy();
  expect(screen.getByText('5 yêu cầu chờ xử lý')).toBeTruthy();
  expect(screen.getByText(/Nguồn: orders, order_items, return_requests/)).toBeTruthy();
  expect(screen.getByText(/Nguồn: inventories, products/)).toBeTruthy();

  // Owner without UC52/UC53/UC44/UC59 sees no links to ungranted report pages.
  expect(screen.queryByRole('link', { name: 'Mở báo cáo doanh thu' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Mở báo cáo tồn kho' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Mở báo cáo tài chính' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Mở báo cáo lợi nhuận' })).toBeNull();

  // Owner WITH UC56 & UC58 gets direct approval links.
  expect(screen.getByRole('link', { name: 'Ngoại lệ giảm giá vượt mức' }).getAttribute('href')).toBe(
    '/management/discount-exceptions',
  );
  expect(screen.getByRole('link', { name: 'Đơn đặt hàng nhập (PO)' }).getAttribute('href')).toBe(
    '/management/large-purchase-approvals',
  );
});

it('isolates failed KPI with retry button, never showing invented 0, and recovers only that KPI', async () => {
  vi.mocked(requestJson)
    .mockResolvedValueOnce({
      ...sampleDashboard,
      kpis: {
        ...sampleDashboard.kpis,
        inventory: { status: 'ERROR', message: 'Không thể tổng hợp KPI tồn khả dụng. Vui lòng thử lại.' },
      },
    })
    .mockResolvedValueOnce({
      ...sampleDashboard,
      requested: ['inventory'],
      kpis: {
        inventory: sampleDashboard.kpis.inventory,
      },
    });

  mount();

  await screen.findByRole('alert');
  expect(
    screen.getByText('Không thể tổng hợp KPI tồn khả dụng. Vui lòng thử lại.'),
  ).toBeTruthy();
  expect(screen.queryByText('0 sản phẩm khả dụng')).toBeNull();
  expect(screen.getByText('9 999 999 999 000 000.00 VND')).toBeTruthy();

  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Thử lại KPI tồn khả dụng' }));

  await screen.findByText('45 sản phẩm khả dụng');
  expect(vi.mocked(requestJson).mock.lastCall?.[0]).toContain('kpis=inventory');
  expect(screen.getByText('9 999 999 999 000 000.00 VND')).toBeTruthy();
});

it('keeps applied filters on global denial/failure and clears stale metrics', async () => {
  mount(['UC54', 'UC52', 'UC53', 'UC59']);
  await screen.findByText('9 999 999 999 000 000.00 VND');
  expect(screen.getByRole('link', { name: 'Mở báo cáo doanh thu' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Mở báo cáo tồn kho' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Mở báo cáo lợi nhuận' })).toBeTruthy();

  const user = userEvent.setup();
  vi.mocked(requestJson).mockRejectedValueOnce(
    new Error('Chỉ Owner đang hoạt động với phiên đầy đủ mới được xem dashboard tổng quan UC54.'),
  );
  await user.selectOptions(screen.getByLabelText('Kênh bán'), 'POS');
  await user.click(screen.getByRole('button', { name: 'Tải dashboard' }));

  await screen.findByRole('alert');
  expect(screen.queryByText('9 999 999 999 000 000.00 VND')).toBeNull();
  expect((screen.getByLabelText('Kênh bán') as HTMLSelectElement).value).toBe('POS');

  await waitFor(() =>
    expect(vi.mocked(requestJson).mock.lastCall?.[0]).toContain('channel=POS'),
  );
});
