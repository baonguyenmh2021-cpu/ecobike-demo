import { beforeEach, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import PromotionsPage from '../../src/features/promotions/PromotionsPage';
import PromotionDetailPage from '../../src/features/promotions/PromotionDetailPage';
import { requestJson } from '../../src/services/http-client';
import { getSession } from '../../src/features/auth/auth.api';

vi.mock('../../src/services/http-client', () => ({ requestJson: vi.fn() }));
vi.mock('../../src/features/auth/auth.api', () => ({ getSession: vi.fn() }));

const managerSession = {
  user: { id: '6', username: 'demo_manager', email: 'manager@example.test', role: 'MANAGER' },
  csrfToken: 'csrf-uc48',
  sessionScope: 'FULL' as const,
  permissions: ['UC48'],
};

const samplePromotion = {
  id: '11',
  code: 'ECO15',
  discountType: 'PERCENTAGE' as const,
  discountValue: '15.00',
  startDate: '2026-12-01T02:00:00.000Z',
  endDate: '2026-12-30T16:59:00.000Z',
  minOrder: '500000.00',
  maxDiscount: '1000000.00',
  channelScope: 'ALL' as const,
  maxUses: 50,
  stackable: false,
  status: 'DRAFT',
  scopeType: 'SKU' as const,
  isPublic: true,
  version: 1,
  usedCount: 0,
  productIds: ['1'],
  products: [{ id: '1', sku: 'XD001', name: 'Xe đạp Eco City', status: 'ACTIVE' }],
  revision: 'a'.repeat(64),
};

function renderWithSession(initialPath: string, element: ReactElement) {
  function Shell() {
    return <Outlet context={managerSession} />;
  }
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route element={<Shell />}>
          <Route path="/management/promotions" element={element} />
          <Route path="/management/promotions/new" element={element} />
          <Route path="/management/promotions/:id" element={element} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(requestJson).mockReset();
  vi.mocked(getSession).mockReset();
  vi.mocked(getSession).mockResolvedValue(managerSession as never);
});

it('UC48 renders empty state and creates draft preserving Idempotency-Key across failed network retry', async () => {
  vi.mocked(requestJson)
    .mockResolvedValueOnce({ total: 0, page: 1, pageSize: 20, promotions: [] })
    .mockRejectedValueOnce(new Error('Lỗi mạng tạm thời'))
    .mockResolvedValueOnce(samplePromotion);

  renderWithSession('/management/promotions/new', <PromotionsPage create />);
  await screen.findByText('Không có chương trình khuyến mãi phù hợp.');

  const u = userEvent.setup();
  await u.type(screen.getByLabelText('Mã khuyến mãi'), 'ECO15');
  await u.click(screen.getByRole('button', { name: 'Lưu chương trình nháp' }));

  await screen.findByRole('alert');
  const firstCall = vi.mocked(requestJson).mock.calls[1];
  await u.click(screen.getByRole('button', { name: 'Lưu chương trình nháp' }));

  await waitFor(() => expect(vi.mocked(requestJson).mock.calls.length).toBeGreaterThan(2));
  expect(vi.mocked(requestJson).mock.calls[2][1]).toEqual(firstCall[1]);
});

it('UC48 detail page activates draft and preserves retry key when network fails', async () => {
  vi.mocked(requestJson)
    .mockResolvedValueOnce(samplePromotion)
    .mockRejectedValueOnce(new Error('Kết nối bị gián đoạn'))
    .mockResolvedValueOnce({ ...samplePromotion, status: 'ACTIVE', version: 2, revision: 'b'.repeat(64) });

  renderWithSession('/management/promotions/11', <PromotionDetailPage />);
  await screen.findByText(/Khuyến mãi · ECO15/);
  expect(screen.getByText(/XD001/)).toBeTruthy();

  const u = userEvent.setup();
  await u.type(screen.getByLabelText('Lý do kích hoạt'), 'Duyệt chiến dịch tháng 12');
  await u.click(screen.getByRole('checkbox', { name: /Tôi xác nhận các điều kiện khuyến mãi/ }));
  await u.click(screen.getByRole('button', { name: 'Kích hoạt chương trình' }));

  await screen.findByRole('alert');
  const firstTransitionCall = vi.mocked(requestJson).mock.calls[1];
  await u.click(screen.getByRole('button', { name: 'Kích hoạt chương trình' }));

  await screen.findByText(/Đã kích hoạt chương trình khuyến mãi/);
  expect(vi.mocked(requestJson).mock.calls[2][1]).toEqual(firstTransitionCall[1]);
});
