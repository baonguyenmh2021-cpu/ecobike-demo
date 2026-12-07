import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import CustomerReturnPage from '../../src/features/returns/CustomerReturnPage';
import StaffReturnDetailPage from '../../src/features/returns/StaffReturnDetailPage';
import { getSession } from '../../src/features/auth/auth.api';
import {
  checkReturnEligibility,
  createPublicReturn,
  decideReturn,
  getStaffReturnDetail,
  receiveReturn,
  recordReturnQc,
} from '../../src/features/returns/returns.api';

vi.mock('../../src/features/auth/auth.api', () => ({
  getSession: vi.fn(),
}));

vi.mock('../../src/features/returns/returns.api', () => ({
  checkReturnEligibility: vi.fn(),
  createPublicReturn: vi.fn(),
  getPublicReturnDetail: vi.fn(),
  listStaffReturns: vi.fn(),
  getStaffReturnDetail: vi.fn(),
  createStaffReturn: vi.fn(),
  receiveReturn: vi.fn(),
  escalateReturnException: vi.fn(),
  recordReturnQc: vi.fn(),
  decideReturn: vi.fn(),
}));

const sampleEligibility = {
  orderId: '91',
  orderCode: 'ORD091',
  channel: 'ONLINE',
  orderStatus: 'DELIVERED',
  paymentStatus: 'PAID',
  deliveredAt: '2026-12-07T10:00:00.000Z',
  returnWindowDays: 7,
  withinReturnWindow: true,
  orderEligible: true,
  returnToken: null,
  items: [
    {
      orderItemId: '501',
      productId: '1',
      sku: 'XD001',
      name: 'Xe đạp Eco',
      productKind: 'VEHICLE',
      orderedQty: 1,
      remainingQty: 1,
      unitPrice: '10000000.00',
      vehicleUnitId: '10',
      frameNumber: 'FRM-001',
      estimatedUnitNet: '10000000.00',
      estimatedUnitTax: '0.00',
    },
  ],
  existingReturns: [],
};

const sampleDetail = {
  id: '33',
  code: 'RET33',
  status: 'RECEIVED_PENDING_APPROVAL',
  qcStatus: 'PENDING',
  requestType: 'RETURN',
  requestedQty: 1,
  approvedQty: null,
  reason: 'Lỗi thắng sau',
  evidenceUrl: null,
  receivedAt: '2026-12-07T12:00:00.000Z',
  inspectedAt: null,
  completedAt: null,
  netReturnAmount: '10000000.00',
  taxReturnAmount: '0.00',
  cogsReversalAmount: '7000000.00',
  order: {
    id: '91',
    code: 'ORD091',
    channel: 'POS',
    status: 'COMPLETED',
    paymentStatus: 'PAID',
    deliveredAt: '2026-12-07T10:00:00.000Z',
    withinReturnWindow: true,
    returnWindowDays: 7,
  },
  item: {
    orderItemId: '501',
    productId: '1',
    sku: 'XD001',
    name: 'Xe đạp Eco',
    productKind: 'VEHICLE',
    orderedQty: 1,
    unitPrice: '10000000.00',
    vehicleUnitId: '10',
    frameNumber: 'FRM-001',
  },
  approvalId: '88',
  approvals: [],
  payments: [{ id: '401', method: 'CASH', amount: '10000000.00', status: 'SUCCESS' }],
  refunds: [],
  invoices: [{ id: '201', code: 'INV201', invoiceType: 'ORIGINAL', totalAmount: '10000000.00', issuedAt: '2026-12-07T10:00:00.000Z' }],
  audits: [],
  capabilities: {
    canReceive: true,
    canQc: true,
    canDecideStandard: true,
    canDecideException: false,
    canAdjustInvoice: true,
    canRefund: true,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
});

it('renders CustomerReturnPage (UC15), checks order eligibility, and submits return request', async () => {
  vi.mocked(getSession).mockResolvedValue({
    user: { id: '1', username: 'demo_user', roleId: '2' },
    csrfToken: 'csrf-cust',
    sessionScope: 'FULL',
    permissions: ['UC15'],
    expiresAt: '2026-12-08T12:00:00.000Z',
  });
  vi.mocked(checkReturnEligibility).mockResolvedValue(sampleEligibility);
  vi.mocked(createPublicReturn).mockResolvedValue({
    id: '33',
    code: 'RET33',
    status: 'REQUESTED',
    withinReturnWindow: true,
    estimatedNetAmount: '10000000.00',
    estimatedTaxAmount: '0.00',
  });

  render(
    <MemoryRouter initialEntries={['/returns/new?code=ORD091']}>
      <Routes>
        <Route path="/returns/new" element={<CustomerReturnPage />} />
      </Routes>
    </MemoryRouter>,
  );

  await screen.findByText(/Trong hạn chính sách \(7 ngày\)/);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Lý do đổi trả'), 'Khách đề nghị trả xe lỗi thắng');
  await user.click(screen.getByRole('button', { name: 'Gửi yêu cầu đổi trả' }));

  await waitFor(() =>
    expect(createPublicReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        orderCode: 'ORD091',
        orderItemId: '501',
        quantity: 1,
        requestType: 'RETURN',
        frameNumber: 'FRM-001',
      }),
      'csrf-cust',
      expect.any(String),
    ),
  );
  await screen.findByText(/Đã tạo yêu cầu đổi trả RET33/);
});

it('renders StaffReturnDetailPage for UC51 decision, UC25 QC, and UC22/UC42 settlement links', async () => {
  vi.mocked(getStaffReturnDetail)
    .mockResolvedValueOnce(sampleDetail)
    .mockResolvedValueOnce({ ...sampleDetail, status: 'APPROVED' })
    .mockResolvedValueOnce({ ...sampleDetail, status: 'COMPLETED', qcStatus: 'PASSED', approvedQty: 1 });

  vi.mocked(decideReturn).mockResolvedValue({
    returnRequestId: '33',
    code: 'RET33',
    status: 'APPROVED',
    approvedQty: 1,
    approvalId: '88',
  });
  vi.mocked(recordReturnQc).mockResolvedValue({
    returnRequestId: '33',
    code: 'RET33',
    status: 'COMPLETED',
    qcStatus: 'PASSED',
    disposition: 'RESTOCKABLE',
  });
  vi.mocked(receiveReturn).mockResolvedValue({
    returnRequestId: '33',
    code: 'RET33',
    status: 'APPROVED',
    qcStatus: 'PENDING',
  });

  const managerSession = {
    user: { id: '6', username: 'demo_manager', roleId: '7' },
    csrfToken: 'csrf-mgr',
    sessionScope: 'FULL' as const,
    permissions: ['UC25', 'UC51', 'UC22', 'UC42'],
  };

  render(
    <MemoryRouter initialEntries={['/management/returns/33']}>
      <Routes>
        <Route element={<Outlet context={managerSession} />}>
          <Route path="/management/returns/:id" element={<StaffReturnDetailPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

  await screen.findByText('Phê duyệt đổi trả thông thường (UC51)');
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Lý do quyết định'), 'Đủ điều kiện trả hàng trong hạn');
  await user.click(screen.getByRole('button', { name: 'Xác nhận quyết định UC51' }));

  await waitFor(() =>
    expect(decideReturn).toHaveBeenCalledWith(
      '33',
      { decision: 'APPROVED', reason: 'Đủ điều kiện trả hàng trong hạn', approvedQty: 1 },
      'csrf-mgr',
      expect.any(String),
    ),
  );

  await screen.findByText('Kiểm tra QC hàng đổi trả (UC25)');
  await user.type(screen.getByLabelText('Ghi chú kết quả kiểm tra QC'), 'Xe đạt chuẩn nhập bán');
  await user.click(screen.getByRole('button', { name: 'Hoàn tất kiểm tra QC' }));

  await screen.findByText(/Tạo yêu cầu hoàn tiền UC42/);
  expect(screen.getByText('Lập chứng từ điều chỉnh UC22')).toBeTruthy();
});
