import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import WarrantyLookupPage from '../../src/features/warranties/WarrantyLookupPage';
import CustomerWarrantyRequestPage from '../../src/features/warranties/CustomerWarrantyRequestPage';
import StaffWarrantyDetailPage from '../../src/features/warranties/StaffWarrantyDetailPage';
import AfterSalesExceptionDetailPage from '../../src/features/approvals/AfterSalesExceptionDetailPage';
import { ApiRequestError } from '../../src/services/http-client';
import { getSession } from '../../src/features/auth/auth.api';
import {
  assessWarrantyRequest,
  createPublicWarrantyRequest,
  escalateWarrantyException,
  getMyWarranties,
  getStaffWarrantyRequestDetail,
  lookupWarrantyByFrame,
  receiveWarrantyRequest,
  requestWarrantyGuestChallenge,
  verifyWarrantyGuestOtp,
} from '../../src/features/warranties/warranties.api';
import {
  decideAfterSalesException,
  getAfterSalesExceptionDetail,
} from '../../src/features/approvals/after-sales-exceptions.api';

vi.mock('../../src/features/auth/auth.api', () => ({
  getSession: vi.fn(),
}));

vi.mock('../../src/features/warranties/warranties.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/warranties/warranties.api')>();
  return {
    ...actual,
    getMyWarranties: vi.fn(),
    lookupWarrantyByFrame: vi.fn(),
    requestWarrantyGuestChallenge: vi.fn(),
    verifyWarrantyGuestOtp: vi.fn(),
    createPublicWarrantyRequest: vi.fn(),
    getStaffWarrantyRequestDetail: vi.fn(),
    receiveWarrantyRequest: vi.fn(),
    assessWarrantyRequest: vi.fn(),
    escalateWarrantyException: vi.fn(),
  };
});

vi.mock('../../src/features/approvals/after-sales-exceptions.api', () => ({
  listAfterSalesExceptions: vi.fn(),
  getAfterSalesExceptionDetail: vi.fn(),
  decideAfterSalesException: vi.fn(),
}));

const sampleLookup = {
  vehicle: {
    vehicleUnitId: '11',
    frameNumber: 'EBM-2026-0011',
    sku: 'XB-PRO-01',
    productName: 'Xe điện EcoBike Pro',
    unitStatus: 'DELIVERED',
    orderCode: 'POS-011',
  },
  warranty: {
    id: '21',
    policyVersion: 'DEMO-V1',
    status: 'ACTIVE',
    startDate: '2026-12-01',
    endDate: '2027-12-01',
    batteryWarrantyEnd: '2027-06-01',
    motorWarrantyEnd: '2027-12-01',
    vehicleActive: true,
    batteryActive: true,
    motorActive: true,
  },
  policySnapshot: {
    versionCode: 'DEMO-V1',
    vehicleMonths: 12,
    batteryMonths: 6,
    motorMonths: 12,
    terms: 'Bảo hành lỗi kỹ thuật nhà sản xuất theo chính sách.',
    maintenanceSchedule: 'Bảo dưỡng định kỳ mỗi 6 tháng.',
  },
  warrantyActionToken: 'guest-action-token',
  warrantyRequests: [],
  repairTickets: [],
};

const sampleStaffDetail = {
  id: '41',
  code: 'WR041',
  status: 'SUBMITTED',
  eligibilityStatus: null,
  eligibilityReason: null,
  examinedBy: null,
  approvalId: null,
  description: 'Pin tụt áp nhanh khi vận hành',
  evidenceUrl: null,
  receivedAt: null,
  vehicle: {
    id: '11',
    product_id: '2',
    frame_number: 'EBM-2026-0011',
    sku: 'XB-PRO-01',
    name: 'Xe điện EcoBike Pro',
    status: 'DELIVERED',
  },
  warranty: {
    id: '21',
    policyVersion: 'DEMO-V1',
    status: 'ACTIVE',
    startDate: '2026-12-01',
    endDate: '2027-12-01',
    batteryWarrantyEnd: '2027-06-01',
    motorWarrantyEnd: '2027-12-01',
    terms: 'Bảo hành lỗi nhà sản xuất.',
    maintenanceSchedule: null,
  },
  coverageEvaluation: {
    vehicle: { hasPolicy: true, statusActive: true, withinTerm: true, coverageEndDate: '2027-12-01', checkDate: '2026-12-07' },
    battery: { hasPolicy: true, statusActive: true, withinTerm: true, coverageEndDate: '2027-06-01', checkDate: '2026-12-07' },
    motor: { hasPolicy: true, statusActive: true, withinTerm: true, coverageEndDate: '2027-12-01', checkDate: '2026-12-07' },
  },
  approvals: [],
  repairTickets: [],
  audits: [],
  capabilities: {
    canReceive: true,
    canAssess: true,
    canRepair: true,
    canDecideException: false,
  },
};

function renderWithOutlet(ui: React.ReactElement, path: string, routePattern: string, session: unknown) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Outlet context={session} />}>
          <Route path={routePattern} element={ui} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

it('prompts guest for OTP on 403 bare frame lookup and unlocks policy snapshot after verification (UC18)', async () => {
  vi.mocked(getSession).mockRejectedValue(new Error('unauthenticated'));
  vi.mocked(lookupWarrantyByFrame)
    .mockRejectedValueOnce(new ApiRequestError('Số khung đơn lẻ chưa đủ xác thực.', 403))
    .mockResolvedValueOnce(sampleLookup);
  vi.mocked(requestWarrantyGuestChallenge).mockResolvedValue({ status: 'IF_MATCHED_CODE_SENT' });
  vi.mocked(verifyWarrantyGuestOtp).mockResolvedValue({ status: 'VERIFIED', frameNumber: 'EBM-2026-0011' });

  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/warranty/lookup']}>
      <Routes>
        <Route path="/warranty/lookup" element={<WarrantyLookupPage />} />
      </Routes>
    </MemoryRouter>,
  );

  await user.type(screen.getByPlaceholderText(/EBM-DEMO-0001/i), 'EBM-2026-0011');
  await user.click(screen.getByRole('button', { name: 'Tra cứu bảo hành' }));

  expect(await screen.findByText(/Nhập email đặt hàng để nhận mã OTP/i)).toBeTruthy();

  await user.type(screen.getByPlaceholderText('khachhang@example.test'), 'guest@example.test');
  await user.click(screen.getByRole('button', { name: 'Gửi mã OTP xác minh' }));

  const otpInput = await screen.findByPlaceholderText('Nhập 6 chữ số');
  await user.type(otpInput, '123456');
  await user.click(screen.getByRole('button', { name: 'Xác nhận OTP & mở thông tin bảo hành' }));

  expect(await screen.findByText('Xe điện EcoBike Pro')).toBeTruthy();
  expect(screen.getByText(/Bảo hành lỗi kỹ thuật nhà sản xuất theo chính sách/i)).toBeTruthy();
});

it('submits customer warranty claim with action token or session CSRF (UC17)', async () => {
  vi.mocked(getSession).mockResolvedValue({
    user: { id: '1', username: 'demo_user', roleId: '2' },
    sessionScope: 'FULL',
    permissions: ['UC17', 'UC18'],
    csrfToken: 'csrf-user',
    expiresAt: '2026-12-08T00:00:00.000Z',
  });
  vi.mocked(getMyWarranties).mockResolvedValue({ warranties: [], requests: [] });
  vi.mocked(lookupWarrantyByFrame).mockResolvedValue(sampleLookup);
  vi.mocked(createPublicWarrantyRequest).mockResolvedValue({
    id: '99',
    code: 'WR099',
    warrantyId: '21',
    vehicleUnitId: '11',
    frameNumber: 'EBM-2026-0011',
    status: 'SUBMITTED',
  });

  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/warranty/request?frame=EBM-2026-0011']}>
      <Routes>
        <Route path="/warranty/request" element={<CustomerWarrantyRequestPage />} />
      </Routes>
    </MemoryRouter>,
  );

  const desc = await screen.findByPlaceholderText(/Pin tụt nhanh/i);
  await user.type(desc, 'Xe sạc không đầy 100% và tự ngắt');
  await user.click(screen.getByRole('button', { name: 'Gửi yêu cầu bảo hành' }));

  await waitFor(() => {
    expect(vi.mocked(createPublicWarrantyRequest)).toHaveBeenCalledTimes(1);
  });
  expect(await screen.findByText(/Mã yêu cầu: WR099/i)).toBeTruthy();
});

it('supports UC33 receive, UC34 assess, and escalates to Owner UC57 exception without clearing notice', async () => {
  vi.mocked(getStaffWarrantyRequestDetail)
    .mockResolvedValueOnce(sampleStaffDetail)
    .mockResolvedValueOnce({ ...sampleStaffDetail, status: 'RECEIVED', receivedAt: '2026-12-07T09:00:00.000Z' })
    .mockResolvedValueOnce({
      ...sampleStaffDetail,
      status: 'ASSESSED',
      receivedAt: '2026-12-07T09:00:00.000Z',
      eligibilityStatus: 'INELIGIBLE',
      eligibilityReason: 'Rơi vỡ do va đập ngoài chính sách',
    })
    .mockResolvedValueOnce({
      ...sampleStaffDetail,
      status: 'ASSESSED',
      receivedAt: '2026-12-07T09:00:00.000Z',
      eligibilityStatus: 'INELIGIBLE',
      eligibilityReason: 'Rơi vỡ do va đập ngoài chính sách',
      approvalId: '501',
      approvals: [
        {
          id: '501',
          approvalType: 'WARRANTY_EXCEPTION',
          status: 'SUBMITTED',
          requestedBy: '4',
          requesterName: 'demo_tech',
          approverId: null,
          approverName: null,
          requestedAmount: '900000.00',
          reason: null,
          decidedAt: null,
          expiresAt: null,
          payload: { costResponsibility: 'STORE_ABSORBED' },
        },
      ],
    });
  vi.mocked(receiveWarrantyRequest).mockResolvedValue({
    warrantyRequestId: '41',
    code: 'WR041',
    status: 'RECEIVED',
    receivedAt: '2026-12-07T09:00:00.000Z',
  });
  vi.mocked(assessWarrantyRequest).mockResolvedValue({
    warrantyRequestId: '41',
    code: 'WR041',
    status: 'ASSESSED',
    eligibilityStatus: 'INELIGIBLE',
    componentScope: 'OTHER',
  });
  vi.mocked(escalateWarrantyException).mockResolvedValue({
    warrantyRequestId: '41',
    code: 'WR041',
    approvalId: '501',
    approvalType: 'WARRANTY_EXCEPTION',
    status: 'SUBMITTED',
  });

  const user = userEvent.setup();
  renderWithOutlet(
    <StaffWarrantyDetailPage />,
    '/management/warranties/41',
    '/management/warranties/:id',
    {
      user: { id: '4', username: 'demo_tech', roleId: '5' },
      sessionScope: 'FULL',
      permissions: ['UC33', 'UC34'],
      csrfToken: 'csrf-tech',
    },
  );

  const condInput = await screen.findByPlaceholderText(/Thân vỏ trầy nhẹ/i);
  await user.type(condInput, 'Khung xe trầy bên trái, phụ kiện đủ');
  await user.click(screen.getByRole('button', { name: /Xác nhận tiếp nhận xe/i }));

  expect(await screen.findByText(/Đã tiếp nhận xe cho phiếu WR041/i)).toBeTruthy();

  await user.selectOptions(screen.getByLabelText(/Bộ phận hư hỏng/i), 'OTHER');
  await user.type(screen.getByPlaceholderText(/Đo nội trở cell pin/i), 'Kiểm tra dấu va đập mạnh');
  await user.type(screen.getByPlaceholderText(/Lỗi cell pin/i), 'Ngoài phạm vi bảo hành tiêu chuẩn');
  await user.click(screen.getByRole('button', { name: /Lưu kết luận kiểm tra/i }));

  expect(await screen.findByText(/Đã lưu đánh giá kỹ thuật/i)).toBeTruthy();

  await user.type(
    screen.getByPlaceholderText(/hết hạn bảo hành pin/i),
    'Đề xuất hỗ trợ ngoại lệ cho khách thân thiết',
  );
  await user.click(screen.getByRole('button', { name: /Trình Chủ cửa hàng duyệt ngoại lệ/i }));

  expect(await screen.findByText(/Đã trình ngoại lệ #501 lên Chủ cửa hàng/i)).toBeTruthy();
});

it('allows Owner UC57 decision while preserving UC34 technical findings verbatim', async () => {
  vi.mocked(getAfterSalesExceptionDetail)
    .mockResolvedValueOnce({
      id: '501',
      approvalType: 'WARRANTY_EXCEPTION',
      refType: 'warranty_requests',
      refId: '41',
      requestedBy: '4',
      requesterName: 'demo_tech',
      approverId: null,
      approverName: null,
      requestedAmount: '900000.00',
      status: 'SUBMITTED',
      expired: false,
      reason: null,
      decidedAt: null,
      requestedVersion: 1,
      createdAt: '2026-12-07T09:10:00.000Z',
      expiresAt: '2026-12-21T09:10:00.000Z',
      requestPayload: { outOfPolicyReason: 'Hỗ trợ khách thân thiết' },
      costResponsibility: 'STORE_ABSORBED',
      decisionEvidence: null,
      returnRequest: null,
      warrantyRequest: {
        id: '41',
        code: 'WR041',
        vehicleUnitId: '11',
        frameNumber: 'EBM-2026-0011',
        sku: 'XB-PRO-01',
        productName: 'Xe điện EcoBike Pro',
        status: 'ASSESSED',
        eligibilityStatus: 'INELIGIBLE',
        eligibilityReason: 'Ngoài phạm vi bảo hành tiêu chuẩn',
        description: 'Pin tụt áp',
        evidenceUrl: null,
        receivedAt: '2026-12-07T09:00:00.000Z',
        policyVersion: 'DEMO-V1',
        warrantyStatus: 'ACTIVE',
        startDate: '2026-12-01',
        endDate: '2027-12-01',
        batteryWarrantyEnd: '2027-06-01',
        motorWarrantyEnd: '2027-12-01',
      },
    })
    .mockResolvedValueOnce({
      id: '501',
      approvalType: 'WARRANTY_EXCEPTION',
      refType: 'warranty_requests',
      refId: '41',
      requestedBy: '4',
      requesterName: 'demo_tech',
      approverId: '7',
      approverName: 'demo_owner',
      requestedAmount: '900000.00',
      status: 'APPROVED',
      expired: false,
      reason: 'Đồng ý hỗ trợ đồng chi trả',
      decidedAt: '2026-12-07T10:00:00.000Z',
      requestedVersion: 1,
      createdAt: '2026-12-07T09:10:00.000Z',
      expiresAt: '2026-12-21T09:10:00.000Z',
      requestPayload: { outOfPolicyReason: 'Hỗ trợ khách thân thiết' },
      costResponsibility: 'CUSTOMER_SHARED',
      decisionEvidence: null,
      returnRequest: null,
      warrantyRequest: {
        id: '41',
        code: 'WR041',
        vehicleUnitId: '11',
        frameNumber: 'EBM-2026-0011',
        sku: 'XB-PRO-01',
        productName: 'Xe điện EcoBike Pro',
        status: 'ASSESSED',
        eligibilityStatus: 'INELIGIBLE',
        eligibilityReason: 'Ngoài phạm vi bảo hành tiêu chuẩn',
        description: 'Pin tụt áp',
        evidenceUrl: null,
        receivedAt: '2026-12-07T09:00:00.000Z',
        policyVersion: 'DEMO-V1',
        warrantyStatus: 'ACTIVE',
        startDate: '2026-12-01',
        endDate: '2027-12-01',
        batteryWarrantyEnd: '2027-06-01',
        motorWarrantyEnd: '2027-12-01',
      },
    });
  vi.mocked(decideAfterSalesException).mockResolvedValue({
    approvalId: '501',
    approvalType: 'WARRANTY_EXCEPTION',
    refType: 'warranty_requests',
    refId: '41',
    refCode: 'WR041',
    status: 'APPROVED',
    costResponsibility: 'CUSTOMER_SHARED',
    technicalFindingPreserved: true,
  });

  const user = userEvent.setup();
  renderWithOutlet(
    <AfterSalesExceptionDetailPage />,
    '/management/after-sales-exceptions/501',
    '/management/after-sales-exceptions/:id',
    {
      user: { id: '7', username: 'demo_owner', roleId: '8' },
      sessionScope: 'FULL',
      permissions: ['UC57'],
      csrfToken: 'csrf-owner',
    },
  );

  await screen.findByText(/Ngoài phạm vi bảo hành tiêu chuẩn/i);
  await user.selectOptions(screen.getByLabelText(/Trách nhiệm chi phí/i), 'CUSTOMER_SHARED');
  await user.type(screen.getByPlaceholderText(/căn cứ thương mại/i), 'Đồng ý hỗ trợ đồng chi trả');
  await user.click(screen.getByRole('button', { name: /Xác nhận quyết định/i }));

  expect(await screen.findByText(/Đã lưu quyết định ngoại lệ #501 \(APPROVED\)/i)).toBeTruthy();
  expect(screen.getByText(/Không đủ điều kiện|Ngoài điều kiện bảo hành/i)).toBeTruthy();
});
