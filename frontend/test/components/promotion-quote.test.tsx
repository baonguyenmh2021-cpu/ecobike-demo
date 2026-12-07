import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import CheckoutPage from '../../src/features/checkout/CheckoutPage';
import PromotionQuotePage from '../../src/features/promotions/PromotionQuotePage';
import { getCart } from '../../src/features/cart/cart.api';
import { getQuote, placeOrder } from '../../src/features/checkout/checkout.api';
import { fetchCatalog } from '../../src/features/products/products.api';
import { quotePromotion } from '../../src/features/promotions/promotions.api';

vi.mock('../../src/features/cart/cart.api', () => ({ getCart: vi.fn() }));
vi.mock('../../src/features/checkout/checkout.api', () => ({ getQuote: vi.fn(), placeOrder: vi.fn() }));
vi.mock('../../src/features/products/products.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/products/products.api')>();
  return { ...actual, fetchCatalog: vi.fn() };
});
vi.mock('../../src/features/promotions/promotions.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/promotions/promotions.api')>();
  return { ...actual, quotePromotion: vi.fn() };
});

const baseCart = {
  items: [{ sku: 'XD001', name: 'Xe đạp mẫu', quantity: 1, unitPrice: '12000000.00', available: 5 }],
  canCheckout: true,
  csrfToken: 'csrf-cart-1',
};

const baseQuote = {
  fulfillmentMethod: 'PICKUP' as const,
  items: [{ sku: 'XD001', name: 'Xe đạp mẫu', quantity: 1, unitPrice: '12000000.00', lineTotal: '12000000.00', taxAmount: '0.00' }],
  subtotal: '12000000.00',
  discountAmount: '0.00',
  promotionCode: null,
  shippingFee: '0.00',
  taxAmount: '0.00',
  total: '12000000.00',
  quoteHash: 'a'.repeat(64),
  note: 'Giá kiểm tra lại khi xác nhận.',
};

const discountedQuote = {
  ...baseQuote,
  discountAmount: '1200000.00',
  promotionCode: 'ECO10',
  total: '10800000.00',
  quoteHash: 'b'.repeat(64),
};

beforeEach(() => {
  vi.mocked(getCart).mockReset();
  vi.mocked(getQuote).mockReset();
  vi.mocked(placeOrder).mockReset();
  vi.mocked(fetchCatalog).mockReset();
  vi.mocked(quotePromotion).mockReset();
});

it('UC23 CheckoutPage applies valid promo, rejects invalid promo cleanly, and submits updated quoteHash', async () => {
  vi.mocked(getCart).mockResolvedValue(baseCart as never);
  vi.mocked(getQuote)
    .mockResolvedValueOnce(baseQuote)
    .mockRejectedValueOnce(new Error('Mã khuyến mãi đã hết lượt sử dụng.'))
    .mockResolvedValueOnce(discountedQuote)
    .mockResolvedValueOnce(baseQuote);
  vi.mocked(placeOrder).mockResolvedValue({
    id: '55',
    code: 'ORD55',
    status: 'PLACED',
    paymentStatus: 'UNPAID',
    discountAmount: '1200000.00',
    promotionCode: 'ECO10',
    total: '10800000.00',
    holdExpiresAt: '2026-12-07T18:00:00.000Z',
  });

  render(
    <MemoryRouter initialEntries={['/checkout']}>
      <Routes>
        <Route path="/checkout" element={<CheckoutPage />} />
      </Routes>
    </MemoryRouter>,
  );

  await screen.findByLabelText('Mã khuyến mãi (tối đa 1 mã/đơn)');
  const u = userEvent.setup();

  await u.type(screen.getByLabelText('Mã khuyến mãi (tối đa 1 mã/đơn)'), 'EXPIRED');
  await u.click(screen.getByRole('button', { name: 'Áp dụng mã' }));
  await screen.findByRole('alert');

  await u.clear(screen.getByLabelText('Mã khuyến mãi (tối đa 1 mã/đơn)'));
  await u.type(screen.getByLabelText('Mã khuyến mãi (tối đa 1 mã/đơn)'), 'ECO10');
  await u.click(screen.getByRole('button', { name: 'Áp dụng mã' }));
  await screen.findByText(/Đang áp dụng mã ECO10/);

  await u.type(screen.getByLabelText('Tên người nhận'), 'Nguyen Van A');
  await u.type(screen.getByLabelText('Số điện thoại'), '0900000001');
  await u.type(screen.getByLabelText('Email nhận mã xác minh đơn hàng'), 'a@example.test');
  await u.click(screen.getByRole('button', { name: 'Xác nhận đặt hàng' }));

  await screen.findByText(/Đã đặt đơn ORD55/);
  expect(vi.mocked(placeOrder).mock.calls[0][0]).toMatchObject({
    quoteHash: 'b'.repeat(64),
    promotionCode: 'ECO10',
  });
});

it('UC23 PromotionQuotePage lets SALES_STAFF preview discount without consuming uses', async () => {
  const salesSession = {
    user: { id: '2', username: 'demo_sales', roleId: '3' },
    csrfToken: 'csrf',
    sessionScope: 'FULL' as const,
    permissions: ['UC23'],
  };
  vi.mocked(fetchCatalog).mockResolvedValue({
    items: [
      {
        id: 1,
        sku: 'XD001',
        name: 'Xe đạp Eco',
        list_price: 12000000,
        list_price_exact: '12000000.00',
        stock_status: 'IN_STOCK',
        primary_image_url: null,
        can_add_to_cart: true,
        product_kind: 'BICYCLE',
      },
    ],
    meta: { page: 1, limit: 50, totalItems: 1, totalPages: 1, hasNext: false, hasPrevious: false },
  });
  vi.mocked(quotePromotion).mockResolvedValue({
    eligible: true,
    channel: 'POS',
    previewOnly: true,
    id: '1',
    code: 'ECO10',
    discountType: 'PERCENTAGE',
    discountValue: '10.00',
    channelScope: 'ALL',
    scopeType: 'ALL',
    subtotal: '12000000.00',
    eligibleSubtotal: '12000000.00',
    discountAmount: '1200000.00',
    finalMerchandise: '10800000.00',
    eligibleProductIds: ['1'],
    requiresApproval: false,
    usedCount: 0,
    maxUses: 100,
  });

  function Shell() {
    return <Outlet context={salesSession} />;
  }
  render(
    <MemoryRouter initialEntries={['/management/promotions/quote']}>
      <Routes>
        <Route element={<Shell />}>
          <Route path="/management/promotions/quote" element={<PromotionQuotePage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

  await screen.findByLabelText('Mã khuyến mãi');
  const u = userEvent.setup();
  await u.type(screen.getByLabelText('Mã khuyến mãi'), 'ECO10');
  await u.click(screen.getByRole('button', { name: 'Kiểm tra mã' }));

  await waitFor(() => expect(screen.getByText(/Kết quả báo giá · ECO10/)).toBeTruthy());
});
