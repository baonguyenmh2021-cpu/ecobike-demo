import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AccountPage from '../../src/features/auth/AccountPage';
import LoginPage from '../../src/features/auth/LoginPage';
import {
  buildLoginPath,
  resolvePostLoginPath,
  sanitizeInternalRedirect,
} from '../../src/features/auth/redirect-utils';
import { SessionProvider } from '../../src/features/auth/session-context';
import ProfilePage from '../../src/features/customers/ProfilePage';
import StoreHeader from '../../src/features/products/StoreHeader';
import { ApiRequestError } from '../../src/services/http-client';
import { getSession, login, logout } from '../../src/features/auth/auth.api';
import {
  getCustomerProfile,
  updateCustomerName,
} from '../../src/features/customers/customers.api';
import { staffApprovalAccess } from '../../src/features/users/staff-approvals.api';

vi.mock('../../src/features/auth/auth.api', () => ({
  getSession: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  changePassword: vi.fn(),
}));

vi.mock('../../src/features/customers/customers.api', () => ({
  getCustomerProfile: vi.fn(),
  updateCustomerName: vi.fn(),
  requestCustomerEmailChange: vi.fn(),
  verifyCustomerEmailChange: vi.fn(),
}));

vi.mock('../../src/features/users/staff-approvals.api', () => ({
  staffApprovalAccess: vi.fn(),
}));

const mockCustomerSession = {
  user: { id: '1', username: 'demo_user', roleId: '2' },
  sessionScope: 'FULL' as const,
  permissions: ['UC01', 'UC02', 'UC03', 'UC09', 'UC16', 'UC18'],
  csrfToken: 'csrf-token-1',
  expiresAt: '2026-12-31T00:00:00.000Z',
};

function LocationEcho() {
  const location = useLocation();
  return <div data-testid="location-echo">{`${location.pathname}${location.search}`}</div>;
}

describe('Customer experience, session context and redirect safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.cookie = 'ecobike_session_hint=1; path=/';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ page: 1, pageSize: 20, total: 0, orders: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    vi.mocked(staffApprovalAccess).mockResolvedValue({
      canPropose: false,
      canDecide: false,
    });
  });

  it('sanitizes internal redirects and blocks open redirects or auth loops', () => {
    expect(sanitizeInternalRedirect('/account/orders/ORD101?tab=1')).toBe(
      '/account/orders/ORD101?tab=1',
    );
    expect(sanitizeInternalRedirect('https://evil.example/phish')).toBeNull();
    expect(sanitizeInternalRedirect('//evil.example/phish')).toBeNull();
    expect(sanitizeInternalRedirect('/\\evil')).toBeNull();
    expect(sanitizeInternalRedirect('javascript:alert(1)')).toBeNull();
    expect(sanitizeInternalRedirect('/login')).toBeNull();

    expect(buildLoginPath('/account')).toBe('/login');
    expect(buildLoginPath('/account/profile')).toBe(
      '/login?redirect=%2Faccount%2Fprofile',
    );
    expect(resolvePostLoginPath('PASSWORD_CHANGE_ONLY', '/account/profile')).toBe(
      '/change-password',
    );
    expect(resolvePostLoginPath('FULL', '/account/orders')).toBe('/account/orders');
  });

  it('StoreHeader distinguishes checking, authenticated (/account), guest (/login) and 5xx error states', async () => {
    let resolvePending: (value: typeof mockCustomerSession) => void = () => {};
    vi.mocked(getSession).mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePending = resolve;
      }),
    );

    render(
      <MemoryRouter initialEntries={['/products']}>
        <SessionProvider>
          <StoreHeader />
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText('Đang kiểm tra…')).toBeTruthy();

    resolvePending(mockCustomerSession);
    const accountLink = await screen.findByRole('link', { name: /Tài khoản · demo_user/ });
    expect(accountLink.getAttribute('href')).toBe('/account');
    expect(screen.getByRole('link', { name: 'Đơn hàng' }).getAttribute('href')).toBe(
      '/account/orders',
    );

    vi.mocked(getSession).mockRejectedValueOnce(new ApiRequestError('Service unavailable', 503));
    cleanup();
    render(
      <MemoryRouter initialEntries={['/products']}>
        <SessionProvider>
          <StoreHeader />
        </SessionProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole('button', { name: /Tài khoản · Thử lại/ })).toBeTruthy();

    vi.mocked(getSession).mockRejectedValueOnce(new ApiRequestError('Unauthorized', 401));
    cleanup();
    render(
      <MemoryRouter initialEntries={['/products']}>
        <SessionProvider>
          <StoreHeader />
        </SessionProvider>
      </MemoryRouter>,
    );
    const loginLink = await screen.findByRole('link', { name: /Tài khoản · Đăng nhập/ });
    expect(loginLink.getAttribute('href')).toBe('/login?redirect=%2Fproducts');

    document.cookie = 'ecobike_session_hint=; Max-Age=0; path=/';
    vi.mocked(getSession).mockClear();
    cleanup();
    render(
      <MemoryRouter initialEntries={['/products']}>
        <SessionProvider>
          <StoreHeader />
        </SessionProvider>
      </MemoryRouter>,
    );
    expect(vi.mocked(getSession)).not.toHaveBeenCalled();
    expect(
      screen.getByRole('link', { name: /Tài khoản · Đăng nhập/ }).getAttribute('href'),
    ).toBe('/login?redirect=%2Fproducts');
  });

  it('LoginPage waits on checking, redirects already-authenticated users cleanly, and blocks open redirects', async () => {
    vi.mocked(getSession).mockResolvedValueOnce(mockCustomerSession);

    render(
      <MemoryRouter initialEntries={['/login?redirect=%2Faccount%2Fprofile']}>
        <SessionProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/account/profile" element={<LocationEcho />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('location-echo').textContent).toBe('/account/profile');
    });

    vi.mocked(getSession).mockResolvedValueOnce({
      ...mockCustomerSession,
      sessionScope: 'PASSWORD_CHANGE_ONLY',
      permissions: ['UC02', 'UC03'],
    });

    cleanup();
    render(
      <MemoryRouter initialEntries={['/login?redirect=%2Faccount%2Forders']}>
        <SessionProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/change-password" element={<LocationEcho />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('location-echo').textContent).toBe('/change-password');
    });

    vi.mocked(getSession)
      .mockRejectedValueOnce(new ApiRequestError('Unauthorized', 401))
      .mockResolvedValueOnce(mockCustomerSession);
    vi.mocked(login).mockResolvedValueOnce({
      user: mockCustomerSession.user,
      sessionScope: 'FULL',
      permissions: mockCustomerSession.permissions,
      expiresAt: mockCustomerSession.expiresAt,
    });

    const u = userEvent.setup();
    cleanup();
    render(
      <MemoryRouter initialEntries={['/login?redirect=https%3A%2F%2Fevil.example']}>
        <SessionProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/account" element={<LocationEcho />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    await u.type(await screen.findByLabelText('Tên tài khoản hoặc email'), 'demo_user');
    await u.type(screen.getByLabelText('Mật khẩu'), 'Demo@1234');
    await u.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    await waitFor(() => {
      expect(screen.getByTestId('location-echo').textContent).toBe('/account');
    });
  });

  it('AccountPage shows real greeting, empty order CTA, missing contact notice and 2-step global logout confirmation', async () => {
    vi.mocked(getSession).mockResolvedValue(mockCustomerSession);
    vi.mocked(getCustomerProfile).mockResolvedValue({
      id: '1',
      username: 'demo_user',
      fullName: 'Khách mẫu 01',
      email: null,
      phone: null,
      emailVerified: false,
    });
    vi.mocked(logout).mockResolvedValue(undefined);

    const u = userEvent.setup();
    cleanup();
    render(
      <MemoryRouter initialEntries={['/account']}>
        <SessionProvider>
          <Routes>
            <Route path="/account" element={<AccountPage />} />
            <Route path="/login" element={<LocationEcho />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Tài khoản của tôi' })).toBeTruthy();
    expect(await screen.findByText(/Xin chào, Khách mẫu 01/)).toBeTruthy();
    expect(screen.getByText(/Thông tin liên hệ của bạn chưa đầy đủ/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Khám phá sản phẩm' }).getAttribute('href')).toBe(
      '/products',
    );
    expect(screen.queryByText('Phạm vi phiên')).toBeNull();

    await u.click(screen.getByRole('button', { name: 'Đăng xuất trên tất cả thiết bị' }));
    expect(screen.getByText(/Xác nhận thu hồi phiên đăng nhập/)).toBeTruthy();
    await u.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(vi.mocked(logout)).not.toHaveBeenCalled();

    await u.click(screen.getByRole('button', { name: 'Đăng xuất trên tất cả thiết bị' }));
    await u.click(screen.getByRole('button', { name: 'Xác nhận đăng xuất toàn bộ thiết bị' }));
    await waitFor(() => {
      expect(vi.mocked(logout)).toHaveBeenCalledWith('csrf-token-1');
      expect(screen.getByTestId('location-echo').textContent).toBe('/login');
    });
  });

  it('ProfilePage preserves entered text on error and handles PASSWORD_CHANGE_ONLY restriction', async () => {
    vi.mocked(getSession).mockResolvedValueOnce(mockCustomerSession);
    vi.mocked(getCustomerProfile).mockResolvedValueOnce({
      id: '1',
      username: 'demo_user',
      fullName: 'Khách mẫu 01',
      email: 'demo_user@example.test',
      phone: '0900000001',
      emailVerified: true,
    });
    vi.mocked(updateCustomerName).mockRejectedValueOnce(new Error('Lỗi tạm thời từ máy chủ.'));

    const u = userEvent.setup();
    cleanup();
    render(
      <MemoryRouter initialEntries={['/account/profile']}>
        <SessionProvider>
          <Routes>
            <Route path="/account/profile" element={<ProfilePage />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    const nameInput = (await screen.findByLabelText('Họ và tên')) as HTMLInputElement;
    await u.clear(nameInput);
    await u.type(nameInput, 'Nguyễn Văn Giữ Dữ Liệu');
    await u.click(screen.getByRole('button', { name: 'Lưu họ tên' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Lỗi tạm thời từ máy chủ.');
    expect(nameInput.value).toBe('Nguyễn Văn Giữ Dữ Liệu');

    vi.mocked(getSession).mockResolvedValueOnce({
      ...mockCustomerSession,
      sessionScope: 'PASSWORD_CHANGE_ONLY',
      permissions: ['UC02', 'UC03'],
    });

    cleanup();
    render(
      <MemoryRouter initialEntries={['/account/profile']}>
        <SessionProvider>
          <Routes>
            <Route path="/account/profile" element={<ProfilePage />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(/Tài khoản đang sử dụng mật khẩu tạm thời/),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Đổi mật khẩu ngay' }).getAttribute('href')).toBe(
      '/change-password',
    );
  });
});
