import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import StaffRepairsPage from '../../src/features/repairs/StaffRepairsPage';
import StaffRepairDetailPage from '../../src/features/repairs/StaffRepairDetailPage';
import {
  createRepairTicket,
  getRepairDetail,
  getRepairOptions,
  issueRepairPart,
  listRepairs,
  quoteRepairTicket,
  recordRepairConsent,
  recordRepairProgress,
  returnRepairPart,
  updateRepairStatus,
} from '../../src/features/repairs/repairs.api';

vi.mock('../../src/features/repairs/repairs.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/repairs/repairs.api')>();
  return {
    ...actual,
    getRepairOptions: vi.fn(),
    listRepairs: vi.fn(),
    getRepairDetail: vi.fn(),
    createRepairTicket: vi.fn(),
    quoteRepairTicket: vi.fn(),
    recordRepairConsent: vi.fn(),
    updateRepairStatus: vi.fn(),
    issueRepairPart: vi.fn(),
    returnRepairPart: vi.fn(),
    recordRepairProgress: vi.fn(),
  };
});

const techSession = {
  user: { id: '4', username: 'demo_tech', roleId: '5' },
  sessionScope: 'FULL' as const,
  permissions: ['UC35', 'UC36', 'UC37'],
  csrfToken: 'csrf-tech',
  expiresAt: '2026-12-08T00:00:00.000Z',
};

const sampleOptions = {
  accessories: [
    { id: '10', sku: 'PK002', name: 'Má phanh đĩa EcoBike', availableQty: 5, averageUnitCost: '80000.00' },
  ],
  assessedClaims: [
    { id: '1', code: 'WR001', frameNumber: 'EBM-2026-0001', productName: 'Xe đạp mẫu', eligibilityStatus: 'ELIGIBLE', exceptionStatus: null },
  ],
};

const samplePaidTicket = {
  id: '55',
  code: 'REP055',
  status: 'WAITING_APPROVAL',
  isWarranty: false,
  diagnosis: 'Hỏng cụm phanh trước',
  intakeNote: null,
  quotedCost: '300000.00',
  totalCost: '0.00',
  approvedAt: null,
  customerApprovalRef: null,
  quoteVersion: 1,
  approvedQuoteVersion: null,
  receivedAt: '2026-12-07T09:00:00.000Z',
  deliveredAt: null,
  technicianCode: 'NV003',
  vehicle: {
    vehicleUnitId: '2',
    frameNumber: 'EBM-2026-0001',
    sku: 'XD001',
    productName: 'Xe đạp EcoBike',
    unitStatus: 'DELIVERED',
  },
  warrantyRequest: null,
  parts: [],
  partSummary: [],
  partMovements: [],
  progress: [
    {
      id: '100',
      status: 'WAITING_APPROVAL',
      note: 'Lập báo giá chờ khách duyệt',
      actor: 'demo_tech',
      occurredAt: '2026-12-07T09:00:00.000Z',
      oldComponentSerial: null,
      newComponentSerial: null,
    },
  ],
  capabilities: {
    canManageRepair: true,
    canManageParts: true,
    canUpdateProgress: true,
  },
};

function renderWithOutlet(ui: React.ReactElement, path: string, routePattern: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Outlet context={techSession} />}>
          <Route path={routePattern} element={ui} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRepairOptions).mockResolvedValue(sampleOptions);
});

it('creates a repair ticket from StaffRepairsPage linking warrantyRequestId (UC35)', async () => {
  vi.mocked(listRepairs).mockResolvedValue({
    page: 1,
    pageSize: 20,
    total: 0,
    tickets: [],
    capabilities: { canManageRepair: true, canManageParts: true, canUpdateProgress: true },
  });
  vi.mocked(createRepairTicket).mockResolvedValue({
    id: '55',
    code: 'REP055',
    status: 'IN_PROGRESS',
    isWarranty: true,
    quoteVersion: 1,
  });

  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/management/repairs?warrantyRequestId=1&frame=EBM-2026-0001']}>
      <Routes>
        <Route element={<Outlet context={techSession} />}>
          <Route path="/management/repairs" element={<StaffRepairsPage />} />
          <Route path="/management/repairs/:id" element={<div>Chi tiết REP055</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

  const diagInput = await screen.findByPlaceholderText(/Hỏng bộ điều tốc/i);
  await user.type(diagInput, 'Thay bộ phanh mới theo chính sách bảo hành');
  await user.click(screen.getByRole('button', { name: /Lập phiếu sửa chữa \(UC35\)/i }));

  expect(await screen.findByText('Chi tiết REP055')).toBeTruthy();
  expect(vi.mocked(createRepairTicket)).toHaveBeenCalledTimes(1);
});

it('completes paid quote consent, parts issue/return, and UC37 progress logging preserving notices', async () => {
  vi.mocked(getRepairDetail)
    .mockResolvedValueOnce(samplePaidTicket)
    .mockResolvedValueOnce({
      ...samplePaidTicket,
      quotedCost: '320000.00',
      quoteVersion: 2,
    })
    .mockResolvedValueOnce({
      ...samplePaidTicket,
      quotedCost: '320000.00',
      quoteVersion: 2,
      approvedQuoteVersion: 2,
      customerApprovalRef: 'ZALO-OK-99',
      approvedAt: '2026-12-07T09:15:00.000Z',
    })
    .mockResolvedValueOnce({
      ...samplePaidTicket,
      status: 'IN_PROGRESS',
      quotedCost: '320000.00',
      quoteVersion: 2,
      approvedQuoteVersion: 2,
      customerApprovalRef: 'ZALO-OK-99',
      approvedAt: '2026-12-07T09:15:00.000Z',
    })
    .mockResolvedValueOnce({
      ...samplePaidTicket,
      status: 'IN_PROGRESS',
      quotedCost: '320000.00',
      totalCost: '160000.00',
      quoteVersion: 2,
      approvedQuoteVersion: 2,
      customerApprovalRef: 'ZALO-OK-99',
      approvedAt: '2026-12-07T09:15:00.000Z',
      partSummary: [
        {
          productId: '10',
          sku: 'PK002',
          name: 'Má phanh đĩa EcoBike',
          issuedQty: 2,
          returnedQty: 0,
          netQty: 2,
          latestUnitCost: '80000.00',
        },
      ],
    })
    .mockResolvedValueOnce({
      ...samplePaidTicket,
      status: 'IN_PROGRESS',
      quotedCost: '320000.00',
      totalCost: '80000.00',
      quoteVersion: 2,
      approvedQuoteVersion: 2,
      customerApprovalRef: 'ZALO-OK-99',
      approvedAt: '2026-12-07T09:15:00.000Z',
      partSummary: [
        {
          productId: '10',
          sku: 'PK002',
          name: 'Má phanh đĩa EcoBike',
          issuedQty: 2,
          returnedQty: 1,
          netQty: 1,
          latestUnitCost: '80000.00',
        },
      ],
    })
    .mockResolvedValueOnce({
      ...samplePaidTicket,
      status: 'QC_DONE',
      quotedCost: '320000.00',
      totalCost: '80000.00',
      quoteVersion: 2,
      approvedQuoteVersion: 2,
      customerApprovalRef: 'ZALO-OK-99',
      approvedAt: '2026-12-07T09:15:00.000Z',
      partSummary: [
        {
          productId: '10',
          sku: 'PK002',
          name: 'Má phanh đĩa EcoBike',
          issuedQty: 2,
          returnedQty: 1,
          netQty: 1,
          latestUnitCost: '80000.00',
        },
      ],
    });

  vi.mocked(quoteRepairTicket).mockResolvedValue({
    repairTicketId: '55',
    code: 'REP055',
    status: 'WAITING_APPROVAL',
    quotedCost: '320000.00',
    quoteVersion: 2,
  });
  vi.mocked(recordRepairConsent).mockResolvedValue({
    repairTicketId: '55',
    code: 'REP055',
    status: 'WAITING_APPROVAL',
    quoteVersion: 2,
    approvedQuoteVersion: 2,
    customerApprovalRef: 'ZALO-OK-99',
    approvedAt: '2026-12-07T09:15:00.000Z',
  });
  vi.mocked(updateRepairStatus).mockResolvedValue({
    repairTicketId: '55',
    code: 'REP055',
    status: 'IN_PROGRESS',
    progressId: '101',
  });
  vi.mocked(issueRepairPart).mockResolvedValue({
    repairTicketId: '55',
    repairPartId: '1',
    stockMovementId: '2',
    productId: '10',
    sku: 'PK002',
    name: 'Má phanh đĩa EcoBike',
    quantity: 2,
    unitCost: '80000.00',
    chargeParty: 'CUSTOMER',
    ticketTotalCost: '160000.00',
  });
  vi.mocked(returnRepairPart).mockResolvedValue({
    repairTicketId: '55',
    repairPartId: '1',
    stockMovementId: '3',
    productId: '10',
    sku: 'PK002',
    name: 'Má phanh đĩa EcoBike',
    returnedQuantity: 1,
    unitCost: '80000.00',
    netRemainingAfterReturn: 1,
    ticketTotalCost: '80000.00',
  });
  vi.mocked(recordRepairProgress).mockResolvedValue({
    progressId: '102',
    repairTicketId: '55',
    code: 'REP055',
    status: 'QC_DONE',
    note: 'Đã kiểm tra chạy thử',
    occurredAt: '2026-12-07T09:30:00.000Z',
  });

  const user = userEvent.setup();
  renderWithOutlet(<StaffRepairDetailPage />, '/management/repairs/55', '/management/repairs/:id');

  const quoteInput = await screen.findByLabelText(/Số tiền báo giá \(VND\)/i);
  await user.clear(quoteInput);
  await user.type(quoteInput, '320000');
  await user.click(screen.getByRole('button', { name: /Cập nhật báo giá cho khách/i }));
  expect(await screen.findByText(/Đã cập nhật báo giá v2/i)).toBeTruthy();

  await user.type(screen.getByPlaceholderText(/ZALO-APPROVE-01/i), 'ZALO-OK-99');
  await user.click(screen.getByRole('button', { name: /Xác nhận khách đồng ý báo giá/i }));
  expect(await screen.findByText(/Đã lưu xác nhận đồng ý báo giá v2/i)).toBeTruthy();

  await user.click(screen.getByRole('button', { name: /Chuyển trạng thái → IN_PROGRESS/i }));
  expect(await screen.findByText(/Đã chuyển phiếu REP055 sang trạng thái IN_PROGRESS/i)).toBeTruthy();

  await user.clear(screen.getByLabelText(/Số lượng xuất/i));
  await user.type(screen.getByLabelText(/Số lượng xuất/i), '2');
  await user.click(screen.getByRole('button', { name: /Xác nhận xuất phụ tùng/i }));
  expect(await screen.findByText(/Đã xuất 2 PK002/i)).toBeTruthy();

  await user.click(screen.getByRole('button', { name: /Hoàn phụ tùng về kho/i }));
  expect(await screen.findByText(/Đã hoàn 1 PK002 về kho/i)).toBeTruthy();

  await user.selectOptions(screen.getByLabelText(/Trạng thái mốc tiến độ/i), 'QC_DONE');
  await user.type(screen.getByPlaceholderText(/Đã kiểm tra|Đã kiểm tra chạy thử/i), 'Đã kiểm tra chạy thử');
  await user.type(screen.getByPlaceholderText(/BAT-OLD-001/i), 'BRK-OLD-1');
  await user.type(screen.getByPlaceholderText(/BAT-NEW-009/i), 'BRK-NEW-2');
  await user.click(screen.getByRole('button', { name: /Cập nhật tiến độ sửa chữa \(UC37\)/i }));
  expect(await screen.findByText(/Đã ghi mốc tiến độ QC_DONE vào nhật ký sửa chữa/i)).toBeTruthy();
});
