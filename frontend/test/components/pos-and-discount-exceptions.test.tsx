import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, createRoutesFromElements, RouterProvider, MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import PosPage from '../../src/features/orders/PosPage';
import DiscountExceptionDetailPage from '../../src/features/approvals/DiscountExceptionDetailPage';
import {
  completePosOrder,
  posDraftDetail,
  posDraftsList,
  posOptions,
  posOrdersList,
  requestDiscountException,
  savePosDraft,
} from '../../src/features/orders/pos.api';
import {
  decideDiscountException,
  discountExceptionDetail,
} from '../../src/features/approvals/discount-exceptions.api';

vi.mock('../../src/features/orders/pos.api', () => ({
  posOptions: vi.fn(),
  posDraftsList: vi.fn(),
  posOrdersList: vi.fn(),
  posDraftDetail: vi.fn(),
  savePosDraft: vi.fn(),
  deletePosDraft: vi.fn(),
  completePosOrder: vi.fn(),
  requestDiscountException: vi.fn(),
}));

vi.mock('../../src/features/approvals/discount-exceptions.api', () => ({
  discountExceptionDetail: vi.fn(),
  decideDiscountException: vi.fn(),
}));

const salesSession = {
  user: { id: '2', username: 'demo_sales', roleId: '3' },
  csrfToken: 'csrf-pos',
  sessionScope: 'FULL' as const,
  permissions: ['UC21', 'UC22', 'UC23'],
};

const ownerSession = {
  user: { id: '7', username: 'demo_owner', roleId: '8' },
  csrfToken: 'csrf-owner',
  sessionScope: 'FULL' as const,
  permissions: ['UC56'],
};

const sampleDraft = {
  id: '20',
  employeeId: '1',
  ownerUserId: '2',
  ownerUsername: 'demo_sales',
  customerId: null,
  customerName: null,
  status: 'OPEN',
  version: 1,
  updatedAt: '2026-12-07T17:00:00.000Z',
  expiresAt: '2026-12-14T17:00:00.000Z',
  expired: false,
  orderId: null,
  items: [
    {
      productId: '1',
      sku: 'XD001',
      name: 'Xe đạp mẫu',
      productKind: 'VEHICLE',
      quantity: 1,
      unitPrice: '10000000.00',
      lineTotal: '10000000.00',
      taxAmount: '0.00',
      available: 2,
      status: 'ACTIVE',
      policyVersion: 'WP1',
    },
  ],
  promotionCode: null,
  promotionId: null,
  promoDiscountAmount: '0.00',
  promoError: null,
  manualDiscountAmount: '500000.00',
  totalDiscountAmount: '500000.00',
  subtotal: '10000000.00',
  taxAmount: '0.00',
  total: '9500000.00',
  note: null,
  policy: { maxAmount: '300000.00', maxPercent: '10.00', configured: true },
  requiresApproval: true,
  quoteHash: 'a'.repeat(64),
  latestApproval: null,
  availableVehicles: [{ id: '5', productId: '1', frameNumber: 'DEMO-FRAME-005', motorNumber: null, batterySerial: null }],
};

beforeEach(() => {
  vi.resetAllMocks();
});

it('UC21 PosPage blocks unapproved excess discount, sends UC56 exception preserving key, and completes when approved', async () => {
  vi.mocked(posOptions).mockResolvedValue({
    products: [{ id: '1', sku: 'XD001', name: 'Xe đạp mẫu', productKind: 'VEHICLE', listPrice: '10000000.00', available: 2, policyVersion: 'WP1' }],
    vehicleUnits: [{ id: '5', productId: '1', frameNumber: 'DEMO-FRAME-005', motorNumber: null, batterySerial: null }],
    customers: [],
    policy: { maxAmount: '300000.00', maxPercent: '10.00', configured: true },
  });
  vi.mocked(posDraftsList).mockResolvedValue({ total: 1, page: 1, pageSize: 20, drafts: [sampleDraft] });
  vi.mocked(posOrdersList).mockResolvedValue({ total: 0, page: 1, pageSize: 20, orders: [] });
  vi.mocked(posDraftDetail)
    .mockResolvedValueOnce(sampleDraft)
    .mockResolvedValueOnce({
      ...sampleDraft,
      latestApproval: {
        id: '88',
        status: 'APPROVED',
        requestedAmount: '500000.00',
        requestedVersion: 1,
        expiresAt: '2026-12-08T17:00:00.000Z',
        expired: false,
        quoteMatches: true,
        approverUsername: 'demo_owner',
        decidedAt: '2026-12-07T17:05:00.000Z',
        reason: 'OK',
      },
    });
  vi.mocked(requestDiscountException)
    .mockRejectedValueOnce(new Error('Lỗi mạng tạm thời'))
    .mockResolvedValueOnce({
      id: '88',
      draftId: '20',
      status: 'SUBMITTED',
      requestedVersion: 1,
      requestedAmount: '500000.00',
      quoteHash: 'a'.repeat(64),
      expiresAt: '2026-12-08T17:00:00.000Z',
    });
  vi.mocked(completePosOrder).mockResolvedValue({
    orderId: '99',
    orderCode: 'POS99',
    draftId: '20',
    status: 'COMPLETED',
    paymentStatus: 'PAID',
    subtotal: '10000000.00',
    discountAmount: '500000.00',
    promotionCode: null,
    approvalId: '88',
    taxAmount: '0.00',
    total: '9500000.00',
    completedAt: '2026-12-07T17:10:00.000Z',
    paymentId: '77',
    cashTransactionId: '66',
    paymentMethod: 'CASH',
    bankReference: null,
    issuedLines: [{ orderItemId: '1', productId: '1', vehicleUnitId: '5', frameNumber: 'DEMO-FRAME-005' }],
    invoice: null,
  });

  function Shell() {
    return <Outlet context={salesSession} />;
  }
  render(
    <RouterProvider router={createMemoryRouter(createRoutesFromElements(
        <Route element={<Shell />}>
          <Route path="/management/pos" element={<PosPage />} />
        </Route>
    ),{initialEntries:['/management/pos']})}/>,
  );

  const openBtn = await screen.findByRole('button', { name: 'Mở nháp #20' });
  const u = userEvent.setup();
  await u.click(openBtn);
  await screen.findByLabelText('Lý do trình Owner duyệt giảm giá');
  expect((screen.getByRole('button', { name: 'Chốt bán hàng & xuất kho' }) as HTMLButtonElement).disabled).toBe(true);

  await u.type(screen.getByLabelText('Lý do trình Owner duyệt giảm giá'), 'Khach de xuat giam theo combo');
  await u.click(screen.getByRole('button', { name: 'Trình Chủ cửa hàng duyệt ngoại lệ' }));
  await screen.findByRole('alert');
  const firstKey = vi.mocked(requestDiscountException).mock.calls[0][2];

  await u.click(screen.getByRole('button', { name: 'Trình Chủ cửa hàng duyệt ngoại lệ' }));
  await waitFor(() => expect(vi.mocked(requestDiscountException).mock.calls.length).toBe(2));
  expect(vi.mocked(requestDiscountException).mock.calls[1][2]).toBe(firstKey);

  await screen.findByLabelText(/Đã thu đủ/);
  await u.click(screen.getByLabelText(/Đã thu đủ/));
  await u.click(screen.getByRole('button', { name: 'Chốt bán hàng & xuất kho' }));
  await screen.findByText(/Biên nhận bán hàng · POS99/);
});

it('UC56 DiscountExceptionDetailPage preserves Idempotency-Key across failed decision retry', async () => {
  vi.mocked(discountExceptionDetail).mockResolvedValue({
    id: '88',
    status: 'SUBMITTED',
    requestedVersion: 1,
    requestedAmount: '500000.00',
    requester: 'demo_sales',
    approver: null,
    decidedAt: null,
    reason: null,
    createdAt: '2026-12-07T17:00:00.000Z',
    expiresAt: '2026-12-08T17:00:00.000Z',
    expired: false,
    selfRequested: false,
    canDecide: true,
    quoteChanged: false,
    revision: 'c'.repeat(64),
    snapshot: {
      draftId: '20',
      draftVersion: 1,
      subtotal: '10000000.00',
      totalDiscountAmount: '500000.00',
      total: '9500000.00',
      reason: 'Khach mua combo',
    },
    draft: {
      id: '20',
      status: 'OPEN',
      version: 1,
      orderId: null,
      expired: false,
      subtotal: '10000000.00',
      totalDiscountAmount: '500000.00',
      total: '9500000.00',
      quoteHash: 'a'.repeat(64),
      items: [],
    },
  });
  vi.mocked(decideDiscountException)
    .mockRejectedValueOnce(new Error('Kết nối gián đoạn'))
    .mockResolvedValueOnce({
      id: '88',
      draftId: '20',
      status: 'APPROVED',
      requestedVersion: 1,
      requestedAmount: '500000.00',
      quoteHash: 'a'.repeat(64),
      decidedAt: '2026-12-07T17:05:00.000Z',
      expiresAt: '2026-12-08T17:05:00.000Z',
    });

  function Shell() {
    return <Outlet context={ownerSession} />;
  }
  render(
    <MemoryRouter initialEntries={['/management/discount-exceptions/88']}>
      <Routes>
        <Route element={<Shell />}>
          <Route path="/management/discount-exceptions/:id" element={<DiscountExceptionDetailPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

  await screen.findByLabelText('Lý do quyết định');
  const u = userEvent.setup();
  await u.type(screen.getByLabelText('Lý do quyết định'), 'Owner duyet giam gia hop le');
  await u.click(screen.getByRole('checkbox'));
  await u.click(screen.getByRole('button', { name: 'Duyệt ngoại lệ' }));

  await screen.findByRole('alert');
  const firstKey = vi.mocked(decideDiscountException).mock.calls[0][3];
  await u.click(screen.getByRole('button', { name: 'Duyệt ngoại lệ' }));

  await screen.findByText(/Đã duyệt ngoại lệ giảm giá #88/);
  expect(vi.mocked(decideDiscountException).mock.calls[1][3]).toBe(firstKey);
});
