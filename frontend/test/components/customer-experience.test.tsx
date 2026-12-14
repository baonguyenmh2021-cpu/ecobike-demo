import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AccountPage from '../../src/features/auth/AccountPage';
import LoginPage from '../../src/features/auth/LoginPage';
import {
  buildLoginPath,
  resolvePostLoginPath,
  sanitizeInternalRedirect,
} from '../../src/features/auth/redirect-utils';
import { SessionProvider, useSession } from '../../src/features/auth/session-context';
import ProfilePage from '../../src/features/customers/ProfilePage';
import StoreHeader from '../../src/features/products/StoreHeader';
import { ApiRequestError } from '../../src/services/http-client';
import { getSession, login, logout } from '../../src/features/auth/auth.api';
import {
  getCustomerProfile,
  updateCustomerProfile,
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
  updateCustomerProfile: vi.fn(),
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

function SessionProbe() {
  const ctx = useSession();
  return (
    <>
      <output data-testid="probe-status">{ctx.status}</output>
      <output data-testid="probe-user">{ctx.session?.user.username ?? ''}</output>
      <button type="button" onClick={() => ctx.markUnauthenticated()}>
        logout-state
      </button>
      <Link to="/account">account</Link>
    </>
  );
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

  afterEach(() => {
    vi.unstubAllEnvs();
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
            <Route path="/" element={<LocationEcho />} />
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
      expect(screen.getByTestId('location-echo').textContent).toBe('/');
    });
  });

  it.each(['profile-success', 'profile-401', 'orders-401'] as const)(
    'keeps account B data and session when superseded account A returns %s',
    async (scenario) => {
      const accountB = {
        ...mockCustomerSession,
        user: { id: '2', username: 'account_b', roleId: '2' },
      };
      const profileB = {
        id: '2', username: 'account_b', fullName: 'Customer B',
        email: 'b@example.test', phone: null, emailVerified: true,
      };
      let resolveProfile!: (value: typeof profileB) => void;
      let rejectProfile!: (cause: unknown) => void;
      let resolveOrders!: (response: Response) => void;
      vi.mocked(getSession).mockReset()
        .mockResolvedValueOnce(mockCustomerSession)
        .mockResolvedValueOnce(accountB);
      vi.mocked(getCustomerProfile).mockReset();
      if (scenario === 'orders-401') {
        vi.mocked(getCustomerProfile).mockResolvedValueOnce({
          ...profileB, id: '1', username: 'demo_user', fullName: 'Customer A',
        });
        vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => {
          resolveOrders = resolve;
        }));
      } else {
        vi.mocked(getCustomerProfile).mockReturnValueOnce(new Promise((resolve, reject) => {
          resolveProfile = resolve;
          rejectProfile = reject;
        }));
      }
      vi.mocked(getCustomerProfile).mockResolvedValue(profileB);
      let refresh!: () => Promise<unknown>;
      function Harness() {
        const ctx = useSession();
        refresh = () => ctx.refreshSession({ force: true });
        return <><SessionProbe /><AccountPage /></>;
      }
      render(
        <MemoryRouter initialEntries={['/account']}>
          <SessionProvider><Harness /></SessionProvider>
        </MemoryRouter>,
      );
      await waitFor(() => expect(getCustomerProfile).toHaveBeenCalledTimes(1));
      await act(async () => { await refresh(); });
      expect(await screen.findByText(/Xin chào, Customer B/)).toBeTruthy();
      await act(async () => {
        if (scenario === 'profile-success') {
          resolveProfile({ ...profileB, id: '1', username: 'demo_user', fullName: 'Customer A' });
        } else if (scenario === 'profile-401') {
          rejectProfile(new ApiRequestError('Old account expired', 401));
        } else {
          resolveOrders(new Response(JSON.stringify({ message: 'Old account expired' }), {
            status: 401, headers: { 'Content-Type': 'application/json' },
          }));
        }
      });
      expect(screen.getByTestId('probe-status').textContent).toBe('authenticated');
      expect(screen.getByTestId('probe-user').textContent).toBe('account_b');
      expect(screen.getByText(/Xin chào, Customer B/)).toBeTruthy();
      expect(screen.queryByText(/Xin chào, Customer A/)).toBeNull();
    },
  );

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
    vi.mocked(updateCustomerProfile).mockRejectedValueOnce(new Error('Lỗi tạm thời từ máy chủ.'));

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
    const phoneInput = screen.getByLabelText('Số điện thoại') as HTMLInputElement;
    expect(phoneInput.value).toBe('0900000001');

    await u.clear(phoneInput);
    await u.type(phoneInput, '123abc');
    await u.click(screen.getByRole('button', { name: 'Lưu thông tin' }));
    expect((await screen.findByRole('alert')).textContent).toContain('8–25 ký tự');
    expect(updateCustomerProfile).not.toHaveBeenCalled();

    await u.clear(nameInput);
    await u.type(nameInput, 'Nguyễn Văn Giữ Dữ Liệu');
    await u.clear(phoneInput);
    await u.type(phoneInput, '0901234567');
    await u.click(screen.getByRole('button', { name: 'Lưu thông tin' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Lỗi tạm thời từ máy chủ.');
    expect(nameInput.value).toBe('Nguyễn Văn Giữ Dữ Liệu');
    expect(phoneInput.value).toBe('0901234567');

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

  it('probes valid HttpOnly session on /login even without ecobike_session_hint', async () => {
    document.cookie = 'ecobike_session_hint=; Max-Age=0; path=/';
    vi.mocked(getSession).mockReset().mockResolvedValueOnce(mockCustomerSession);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <SessionProvider>
          <SessionProbe />
        </SessionProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('probe-status').textContent).toBe('authenticated');
    expect(screen.getByTestId('probe-user').textContent).toBe('demo_user');
  });

  it('revalidates server session when navigating internally from public route to protected route without hint, without 401 redirect loop', async () => {
    document.cookie = 'ecobike_session_hint=; Max-Age=0; path=/';
    vi.mocked(getSession).mockReset().mockResolvedValueOnce(mockCustomerSession);

    render(
      <MemoryRouter initialEntries={['/']}>
        <SessionProvider>
          <Routes>
            <Route path="*" element={<SessionProbe />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(getSession).not.toHaveBeenCalled();
    expect(screen.getByTestId('probe-status').textContent).toBe('unauthenticated');

    await act(async () => {
      screen.getByRole('link', { name: 'account' }).click();
    });

    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('probe-status').textContent).toBe('authenticated');

    // Also verify 401 on public->protected (/account/profile) redirects to /login?redirect=... without a second /auth/me loop
    cleanup();
    vi.mocked(getSession).mockReset().mockRejectedValueOnce(new ApiRequestError('Unauthorized', 401));
    render(
      <MemoryRouter initialEntries={['/']}>
        <SessionProvider>
          <Routes>
            <Route path="/" element={<Link to="/account/profile">go-account-profile</Link>} />
            <Route path="/account/profile" element={<AccountPage />} />
            <Route path="/login" element={<LocationEcho />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );
    await act(async () => {
      screen.getByRole('link', { name: 'go-account-profile' }).click();
    });
    await waitFor(() => {
      expect(screen.getByTestId('location-echo').textContent).toBe(
        '/login?redirect=%2Faccount%2Fprofile',
      );
    });
    expect(getSession).toHaveBeenCalledTimes(1);
  });

  it('invalidates in-flight /auth/me responses when markUnauthenticated() is called', async () => {
    let resolvePending!: (value: typeof mockCustomerSession) => void;
    vi.mocked(getSession).mockReset().mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePending = resolve;
      }),
    );

    render(
      <MemoryRouter initialEntries={['/account']}>
        <SessionProvider>
          <SessionProbe />
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('probe-status').textContent).toBe('checking');
    await act(async () => {
      screen.getByRole('button', { name: 'logout-state' }).click();
    });
    expect(screen.getByTestId('probe-status').textContent).toBe('unauthenticated');

    await act(async () => {
      resolvePending(mockCustomerSession);
    });
    expect(screen.getByTestId('probe-status').textContent).toBe('unauthenticated');
    expect(screen.getByTestId('probe-user').textContent).toBe('');
  });

  it('ignores stale Account A /auth/me response when logging in as Account B while old request is pending', async () => {
    let resolveSlowAccountA!: (value: typeof mockCustomerSession) => void;
    const accountBSession = {
      ...mockCustomerSession,
      user: { id: '2', username: 'account_b', roleId: '2' },
    };

    vi.mocked(getSession)
      .mockReset()
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveSlowAccountA = resolve;
        }),
      )
      .mockResolvedValueOnce(accountBSession);

    let captureRefresh!: (opts?: { force?: boolean }) => Promise<unknown>;
    function Harness() {
      const ctx = useSession();
      captureRefresh = ctx.refreshSession;
      return (
        <>
          <output data-testid="probe-status">{ctx.status}</output>
          <output data-testid="probe-user">{ctx.session?.user.username ?? ''}</output>
        </>
      );
    }

    render(
      <MemoryRouter initialEntries={['/login']}>
        <SessionProvider>
          <Harness />
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('probe-status').textContent).toBe('checking');
    await act(async () => {
      await captureRefresh({ force: true });
    });
    expect(screen.getByTestId('probe-status').textContent).toBe('authenticated');
    expect(screen.getByTestId('probe-user').textContent).toBe('account_b');

    await act(async () => {
      resolveSlowAccountA(mockCustomerSession);
    });
    expect(screen.getByTestId('probe-status').textContent).toBe('authenticated');
    expect(screen.getByTestId('probe-user').textContent).toBe('account_b');
  });

  it('probes public routes without hint when frontend and backend use different hostnames and handles cross-tab logout', async () => {
    document.cookie = 'ecobike_session_hint=; Max-Age=0; path=/';
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.ecobike.test');
    vi.mocked(getSession).mockReset().mockResolvedValueOnce(mockCustomerSession);

    const channels: Array<{ onmessage: ((e: MessageEvent) => void) | null }> = [];
    class FakeBroadcastChannel {
      private listeners: Array<(e: MessageEvent) => void> = [];
      constructor(public name: string) {
        channels.push(this as unknown as { onmessage: ((e: MessageEvent) => void) | null });
      }
      addEventListener(_type: string, cb: (e: MessageEvent) => void) {
        this.listeners.push(cb);
      }
      removeEventListener(_type: string, cb: (e: MessageEvent) => void) {
        this.listeners = this.listeners.filter((fn) => fn !== cb);
      }
      postMessage(data: unknown) {
        for (const ch of channels as unknown as FakeBroadcastChannel[]) {
          if (ch !== this && ch.name === this.name) {
            for (const fn of ch.listeners) {
              fn({ data } as MessageEvent);
            }
          }
        }
      }
      close() {}
      onmessage = null;
    }
    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);

    render(
      <MemoryRouter initialEntries={['/products']}>
        <SessionProvider>
          <SessionProbe />
        </SessionProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('probe-status').textContent).toBe('authenticated'));

    await act(async () => {
      const sibling = new FakeBroadcastChannel('ecobike_auth_sync');
      sibling.postMessage({ type: 'LOGOUT' });
    });
    expect(screen.getByTestId('probe-status').textContent).toBe('unauthenticated');
  });
});
