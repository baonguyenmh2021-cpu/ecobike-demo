import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import * as http from '../../src/services/http-client';
import StaffOrderDetailPage from '../../src/features/orders/StaffOrderDetailPage';
import StaffOrdersPage from '../../src/features/orders/StaffOrdersPage';
import OrderHoldStatus from '../../src/features/orders/OrderHoldStatus';
import OrderDetailPanel from '../../src/features/orders/OrderDetailPanel';
import { cancelOrder, getTracking, type TrackingDetail } from '../../src/features/orders/tracking.api';
import { confirmStaffOrder, getStaffOrder, listStaffOrders, type StaffOrderDetail } from '../../src/features/orders/staff-orders.api';

const { authError } = vi.hoisted(() => ({ authError: vi.fn(() => false) }));
vi.mock('../../src/features/auth/session-context', () => ({ useOptionalSession: () => ({ handleAuthError: authError }) }));
vi.mock('../../src/features/orders/staff-orders.api', () => ({
  confirmStaffOrder: vi.fn(), getStaffOrder: vi.fn(), listStaffOrders: vi.fn(),
}));
vi.mock('../../src/features/orders/tracking.api', () => ({ cancelOrder: vi.fn(), getTracking: vi.fn() }));

const SESSION = { user: { id: '1', username: 'sales', roleId: '3' }, permissions: ['UC20'], sessionScope: 'FULL', csrfToken: 'test-csrf' };
function order(overrides: Partial<StaffOrderDetail> = {}): StaffOrderDetail {
  return {
    id: '1', code: 'ORD1', status: 'PLACED', paymentStatus: 'UNPAID', total: '17900000.00',
    placedAt: new Date().toISOString(), holdExpiresAt: new Date(Date.now() + 600_000).toISOString(),
    fulfillmentMethod: 'PICKUP', receiverName: 'Test customer', receiverPhone: '0900000001', shippingAddress: null,
    items: [{ id: '1', sku: 'XE1', name: 'Xe thử nghiệm', quantity: 1, reservationStatus: 'HELD', reservationExpiresAt: null }],
    ...overrides,
  };
}
function detailScreen() {
  return render(<MemoryRouter initialEntries={['/management/orders/1']}><Routes>
    <Route element={<><Link to="/management/orders/2">Đơn khác</Link><Outlet context={SESSION} /></>}>
      <Route path="/management/orders/:id" element={<StaffOrderDetailPage />} />
    </Route>
  </Routes></MemoryRouter>);
}

describe('Order hold and safe confirmation UX', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(http, 'getApiNow').mockImplementation(() => Date.now());
    vi.mocked(getStaffOrder).mockReset().mockResolvedValue(order());
    vi.mocked(confirmStaffOrder).mockReset();
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('uses the response date for its display clock when the local calendar is wrong', async () => {
    vi.restoreAllMocks();
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2040-01-01T00:00:00Z'));
    const date = 'Sun, 13 Dec 2026 13:00:00 GMT';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { headers: { Date: date } })));
    await http.requestJson('/clock-fixture');
    expect(http.getApiNow()).toBeGreaterThanOrEqual(Date.parse(date));
    expect(http.getApiNow()).toBeLessThan(Date.parse(date) + 2000);
  });

  it('updates a near-expiry countdown without declaring cancellation or refund', () => {
    vi.useFakeTimers();
    render(<OrderHoldStatus status="PLACED" expiresAt={new Date(Date.now() + 2000).toISOString()} customer />);
    expect(screen.getByRole('heading', { name: 'Sắp hết hạn giữ hàng' })).toBeTruthy();
    act(() => { vi.advanceTimersByTime(2100); });
    expect(screen.getByRole('heading', { name: 'Đã hết hạn giữ hàng' })).toBeTruthy();
    expect(screen.getByText(/không có nghĩa đơn đã tự hủy hoặc đã hoàn tiền/)).toBeTruthy();
  });

  it('does not call an old retained deadline expired after confirmation', () => {
    render(<OrderHoldStatus status="CONFIRMED" expiresAt="2020-01-01T00:00:00Z" />);
    expect(screen.queryByRole('region', { name: 'Thời hạn giữ hàng' })).toBeNull();
  });

  it.each([null, 'invalid', '2020-01-01T00:00:00Z'])('blocks unsafe confirmation with deadline %s', async (deadline) => {
    vi.mocked(getStaffOrder).mockResolvedValue(order({ holdExpiresAt: deadline }));
    detailScreen();
    await screen.findByRole('heading', { name: 'ORD1' });
    const button = screen.getByRole('button', { name: 'Xác nhận đơn' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(confirmStaffOrder).not.toHaveBeenCalled();
    expect(screen.getByText('Mới đặt')).toBeTruthy();
    if (deadline === '2020-01-01T00:00:00Z') {
      expect(screen.getByRole('region', { name: 'Bước tiếp theo' }).textContent).toContain('Thời hạn giữ hàng đã qua');
    }
  });

  it('submits once and preserves confirmed proof when the following read fails', async () => {
    let resolve!: (value: { status: string; changed: boolean }) => void;
    vi.mocked(confirmStaffOrder).mockReturnValue(new Promise((r) => { resolve = r; }));
    vi.mocked(getStaffOrder).mockResolvedValueOnce(order()).mockRejectedValueOnce(new Error('Read unavailable'));
    detailScreen();
    const button = await screen.findByRole('button', { name: 'Xác nhận đơn' });
    fireEvent.click(button); fireEvent.click(button);
    expect(confirmStaffOrder).toHaveBeenCalledTimes(1);
    expect(confirmStaffOrder).toHaveBeenCalledWith('1', 'test-csrf');
    await act(async () => { resolve({ status: 'CONFIRMED', changed: true }); });
    expect(await screen.findByText(/Đơn đã được xác nhận\. Hàng đang giữ/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Read unavailable');
    expect(screen.queryByRole('button', { name: 'Xác nhận đơn' })).toBeNull();
    vi.mocked(getStaffOrder).mockResolvedValue(order({ status: 'CONFIRMED' }));
    await userEvent.click(screen.getByRole('button', { name: 'Tải lại thông tin đơn' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(confirmStaffOrder).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('refreshes after 409 without assuming its cause (latest expired: %s)', async (expired) => {
    vi.mocked(confirmStaffOrder).mockRejectedValue(new http.ApiRequestError('Conflict from server', 409));
    vi.mocked(getStaffOrder).mockResolvedValueOnce(order()).mockResolvedValueOnce(order({
      holdExpiresAt: new Date(Date.now() + (expired ? -1000 : 600_000)).toISOString(),
    }));
    detailScreen();
    await userEvent.click(await screen.findByRole('button', { name: 'Xác nhận đơn' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Conflict from server');
    expect(Boolean(screen.queryByRole('heading', { name: 'Đã hết hạn giữ hàng' }))).toBe(expired);
    expect(getStaffOrder).toHaveBeenCalledTimes(2);
    expect(confirmStaffOrder).toHaveBeenCalledTimes(1);
  });

  it('recovers a lost confirmation response by reading state instead of resending', async () => {
    vi.mocked(confirmStaffOrder).mockRejectedValue(new TypeError('Connection lost'));
    vi.mocked(getStaffOrder).mockResolvedValueOnce(order()).mockResolvedValueOnce(order({ status: 'CONFIRMED' }));
    detailScreen();
    await userEvent.click(await screen.findByRole('button', { name: 'Xác nhận đơn' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Xác nhận đơn' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Tải lại thông tin đơn' }));
    expect(await screen.findByText('Đã xác nhận')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Xác nhận đơn' })).toBeNull();
    expect(confirmStaffOrder).toHaveBeenCalledTimes(1);
  });

  it('ignores an old read error after navigating to another order', async () => {
    let reject!: (reason: Error) => void;
    vi.mocked(getStaffOrder).mockReturnValueOnce(new Promise((_resolve, r) => { reject = r; }))
      .mockResolvedValueOnce(order({ id: '2', code: 'ORD2' }));
    detailScreen();
    await userEvent.click(screen.getByRole('link', { name: 'Đơn khác' }));
    expect(await screen.findByRole('heading', { name: 'ORD2' })).toBeTruthy();
    await act(async () => { reject(new http.ApiRequestError('Old session', 401)); });
    expect(authError).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows list read failure rather than a false zero, and supports retry', async () => {
    vi.mocked(listStaffOrders).mockRejectedValueOnce(new Error('Read unavailable'))
      .mockResolvedValueOnce({ page: 1, pageSize: 20, total: 0, orders: [] });
    render(<MemoryRouter><StaffOrdersPage /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('0 đơn')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Thử lại tải danh sách' }));
    expect(await screen.findByText('0 đơn')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each(['success', '401'] as const)('ignores a previous customer order cancellation returning %s after switching orders', async (outcome) => {
    const customerOrder: TrackingDetail = {
      code: 'ORD_A', status: 'PLACED', paymentStatus: 'UNPAID', fulfillmentMethod: 'PICKUP',
      cancellationToken: 'opaque-test-token', feedbackToken: 'opaque-feedback', receiverName: 'Customer',
      receiverPhone: null, shippingAddress: null, subtotal: '100', discountAmount: '0', shippingFee: '0',
      taxAmount: '0', total: '100', placedAt: new Date().toISOString(), holdExpiresAt: null, items: [], shipments: [],
    };
    let resolve!: (value: { status: string; changed: boolean }) => void;
    let reject!: (reason: Error) => void;
    vi.mocked(cancelOrder).mockReturnValue(new Promise((r, j) => { resolve = r; reject = j; }));
    const changed = vi.fn(), notice = vi.fn(), error = vi.fn();
    const panel = render(<MemoryRouter><OrderDetailPanel detail={customerOrder} onDetailChange={changed} onNotice={notice} onError={error} /></MemoryRouter>);
    await userEvent.type(screen.getByLabelText('Lý do hủy'), 'Customer cancellation request');
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận yêu cầu hủy' }));
    expect(cancelOrder).toHaveBeenCalledWith('ORD_A', 'Customer cancellation request', 'opaque-test-token');
    panel.rerender(<MemoryRouter><OrderDetailPanel detail={{ ...customerOrder, code: 'ORD_B' }} onDetailChange={changed} onNotice={notice} onError={error} /></MemoryRouter>);
    const noticesBefore = notice.mock.calls.length, errorsBefore = error.mock.calls.length;
    await act(async () => {
      if (outcome === 'success') resolve({ status: 'CANCELED', changed: true });
      else reject(new http.ApiRequestError('Old session', 401));
    });
    expect(getTracking).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    expect(authError).not.toHaveBeenCalled();
    expect(notice).toHaveBeenCalledTimes(noticesBefore);
    expect(error).toHaveBeenCalledTimes(errorsBefore);
    expect((screen.getByLabelText('Lý do hủy') as HTMLTextAreaElement).value).toBe('');
  });
});
