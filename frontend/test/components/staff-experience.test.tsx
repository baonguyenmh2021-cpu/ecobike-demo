import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AuthSession } from '../../src/features/auth/auth.api';
import AccountPage from '../../src/features/auth/AccountPage';
import LoginPage from '../../src/features/auth/LoginPage';
import { SessionProvider, useSession } from '../../src/features/auth/session-context';
import StoreNotFoundPage from '../../src/features/health/StoreNotFoundPage';
import ManagementLayout from '../../src/features/management/ManagementLayout';
import ManagementNotFoundPage from '../../src/features/management/ManagementNotFoundPage';
import ManagementWorkspacePage from '../../src/features/management/ManagementWorkspacePage';
import {
  EMPTY_STAFF_CAPABILITIES,
  getVisibleManagementGroups,
  resolvePostLoginDestination,
  type StaffCapabilities,
} from '../../src/features/management/management-navigation';
import StoreHeader from '../../src/features/products/StoreHeader';
import { ApiRequestError, requestJson } from '../../src/services/http-client';

vi.mock('../../src/services/http-client', async () => {
  const actual = await vi.importActual<typeof import('../../src/services/http-client')>(
    '../../src/services/http-client',
  );
  return {
    ...actual,
    requestJson: vi.fn(),
  };
});

const requestJsonMock = vi.mocked(requestJson);

function buildSession(
  overrides: Partial<AuthSession> & {
    permissions?: string[];
    user?: Partial<AuthSession['user']>;
  } = {},
): AuthSession {
  return {
    user: {
      id: overrides.user?.id ?? '10',
      username: overrides.user?.username ?? 'staff_member',
      roleId: overrides.user?.roleId ?? '2',
      roleCode: overrides.user?.roleCode,
      roleName: overrides.user?.roleName,
      fullName: overrides.user?.fullName,
    },
    sessionScope: overrides.sessionScope ?? 'FULL',
    permissions: overrides.permissions ?? ['UC02', 'UC03'],
    csrfToken: overrides.csrfToken ?? 'csrf-token-1',
    expiresAt: overrides.expiresAt ?? '2026-12-31T23:59:59Z',
  };
}

const ROLE_PERMISSION_SETS: Record<
  string,
  { permissions: string[]; caps: StaffCapabilities; expectedLabels: string[]; forbiddenLabels: string[] }
> = {
  SALES_STAFF: {
    permissions: ['UC02', 'UC03', 'UC12', 'UC20', 'UC21', 'UC22', 'UC23', 'UC24', 'UC25'],
    caps: EMPTY_STAFF_CAPABILITIES,
    expectedLabels: [
      'Đơn online',
      'Bán tại quầy (POS)',
      'Khách hàng',
      'Đổi trả & QC',
      'Kiểm tra khuyến mãi',
      'Thanh toán',
      'Chứng từ',
    ],
    forbiddenLabels: ['Xuất kho', 'Đối soát', 'Tài khoản', 'Tổng quan Owner'],
  },
  WAREHOUSE_STAFF: {
    permissions: ['UC02', 'UC03', 'UC26', 'UC27', 'UC28', 'UC29', 'UC30', 'UC31', 'UC32'],
    caps: EMPTY_STAFF_CAPABILITIES,
    expectedLabels: [
      'Xuất kho',
      'Vận chuyển',
      'Đặt hàng nhập',
      'Nhận hàng & QC',
      'Kiểm kê kho',
      'Cảnh báo tồn',
      'Dữ liệu kỹ thuật SKU',
    ],
    forbiddenLabels: ['Đơn online', 'Thanh toán', 'Tài khoản', 'Duyệt kiểm kê'],
  },
  TECHNICIAN: {
    permissions: ['UC02', 'UC03', 'UC33', 'UC34', 'UC35', 'UC36', 'UC37'],
    caps: EMPTY_STAFF_CAPABILITIES,
    expectedLabels: ['Bảo hành', 'Sửa chữa'],
    forbiddenLabels: ['Đơn online', 'Xuất kho', 'Thanh toán', 'Tài khoản'],
  },
  ACCOUNTANT: {
    permissions: ['UC02', 'UC03', 'UC12', 'UC38', 'UC39', 'UC40', 'UC41', 'UC42', 'UC43', 'UC44', 'UC45'],
    caps: { ...EMPTY_STAFF_CAPABILITIES, countAccountant: true },
    expectedLabels: [
      'Thanh toán',
      'Hoàn tiền',
      'Đối soát',
      'Công nợ',
      'Sổ thu chi',
      'Tài chính nội bộ',
      'Giá vốn kiểm kê',
    ],
    forbiddenLabels: ['Đơn online', 'Tài khoản', 'Duyệt kiểm kê', 'Tổng quan Owner'],
  },
  MANAGER: {
    permissions: ['UC02', 'UC03', 'UC46', 'UC47', 'UC48', 'UC49', 'UC50', 'UC51', 'UC52', 'UC53'],
    caps: EMPTY_STAFF_CAPABILITIES,
    expectedLabels: [
      'Nhân viên',
      'Nhà cung cấp',
      'Khuyến mãi',
      'Phản hồi',
      'Duyệt đơn nhập',
      'Đổi trả & QC',
      'Báo cáo doanh thu',
      'Báo cáo tồn kho',
    ],
    forbiddenLabels: ['Tổng quan Owner', 'Tài khoản', 'Nhật ký hệ thống', 'Tài chính nội bộ'],
  },
  OWNER: {
    permissions: ['UC02', 'UC03', 'UC54', 'UC55', 'UC56', 'UC57', 'UC58', 'UC59'],
    caps: { ...EMPTY_STAFF_CAPABILITIES, staffOwner: true, countOwner: true },
    expectedLabels: [
      'Tổng quan Owner',
      'Duyệt giá & SKU',
      'Duyệt giảm giá',
      'Ngoại lệ hậu mãi',
      'Ngân sách nhập',
      'Duyệt kiểm kê',
      'Đề xuất tài khoản',
    ],
    // Owner does not inherit Admin or Sales/Accountant permissions implicitly
    forbiddenLabels: ['Tài khoản', 'Nhật ký hệ thống', 'Vai trò và phân quyền', 'Đơn online', 'Thanh toán'],
  },
  ADMIN: {
    permissions: ['UC02', 'UC03', 'UC60', 'UC61', 'UC62', 'UC63', 'UC64'],
    caps: { ...EMPTY_STAFF_CAPABILITIES, staffProposer: true },
    expectedLabels: [
      'Tài khoản',
      'Tạo nhân sự',
      'Đề xuất tài khoản',
      'Thay đổi phân quyền',
      'Vai trò và phân quyền',
      'Nhật ký hệ thống',
    ],
    // Admin does not inherit Owner/Sales permissions implicitly
    forbiddenLabels: ['Tổng quan Owner', 'Duyệt giá & SKU', 'Đơn online', 'Thanh toán', 'Nhân viên'],
  },
};

function installMockMatchMedia(matches: boolean) {
  let changeHandler: ((event: MediaQueryListEvent) => void) | null = null;
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: (_event: string, listener: (event: MediaQueryListEvent) => void) => {
        changeHandler = listener;
      },
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: (event: MediaQueryListEvent) => {
        changeHandler?.(event);
        return true;
      },
    })),
  });
}

function PathTracker() {
  const location = useLocation();
  return <div data-testid="current-path">{`${location.pathname}${location.search}`}</div>;
}

describe('Staff navigation, workspace, and multi-role UX', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.cookie = 'ecobike_session_hint=; Max-Age=0; path=/';
    installMockMatchMedia(false);
  });

  it('derives sidebar navigation strictly from server permissions across all 7 role groups without Owner/Admin overreach', () => {
    for (const [roleName, spec] of Object.entries(ROLE_PERMISSION_SETS)) {
      // Intentionally pass misleading username & roleId to verify zero hardcoding
      const session = buildSession({
        user: { id: '99', username: 'arbitrary_user', roleId: '999' },
        permissions: spec.permissions,
      });
      const groups = getVisibleManagementGroups(session, spec.caps);
      const labels = groups.flatMap((group) => group.items.map((item) => item.label));

      for (const expected of spec.expectedLabels) {
        expect(labels, `${roleName} missing ${expected}`).toContain(expected);
      }
      for (const forbidden of spec.forbiddenLabels) {
        expect(labels, `${roleName} should not see ${forbidden}`).not.toContain(forbidden);
      }
    }
  });

  it('routes post-login by permission set, safe permitted redirect, hybrid chooser, single-task landing, and PASSWORD_CHANGE_ONLY', () => {
    const salesSession = buildSession({
      permissions: ROLE_PERMISSION_SETS.SALES_STAFF.permissions,
    });
    expect(
      resolvePostLoginDestination(salesSession, EMPTY_STAFF_CAPABILITIES, '/management/orders'),
    ).toBe('/management/orders');
    // Disallowed route for Sales must not bounce into Owner pricing page
    expect(
      resolvePostLoginDestination(salesSession, EMPTY_STAFF_CAPABILITIES, '/management/pricing'),
    ).toBe('/management');
    expect(
      resolvePostLoginDestination(salesSession, EMPTY_STAFF_CAPABILITIES, null),
    ).toBe('/management');

    // Minimal staff user with a single granted workflow goes directly to it
    const minimalOrdersUser = buildSession({
      permissions: ['UC02', 'UC03', 'UC20'],
    });
    expect(
      resolvePostLoginDestination(minimalOrdersUser, EMPTY_STAFF_CAPABILITIES, null),
    ).toBe('/management/orders');

    // Hybrid staff + customer chooses between workspace and personal shopping on /account
    const hybridUser = buildSession({
      permissions: ['UC02', 'UC03', 'UC09', 'UC16', 'UC20', 'UC21'],
    });
    expect(
      resolvePostLoginDestination(hybridUser, EMPTY_STAFF_CAPABILITIES, null),
    ).toBe('/account');

    // Staff account granted only Owner count capability resolves /management/stock-count-approvals
    const minimalCountOwner = buildSession({
      permissions: ['UC02', 'UC03'],
    });
    expect(
      resolvePostLoginDestination(
        minimalCountOwner,
        { ...EMPTY_STAFF_CAPABILITIES, countOwner: true },
        null,
      ),
    ).toBe('/management/stock-count-approvals');

    // Temporary credentials always lock onto password change regardless of redirect
    const tempSession = buildSession({
      sessionScope: 'PASSWORD_CHANGE_ONLY',
      permissions: ['UC03'],
    });
    expect(
      resolvePostLoginDestination(tempSession, EMPTY_STAFF_CAPABILITIES, '/management/orders'),
    ).toBe('/change-password');
  });

  it('renders Staff Account with server role evidence, workspace CTA, honest global logout, and hides customer-only panels when customer perms are absent', async () => {
    const staffSession = buildSession({
      user: { id: '21', username: 'staff_tester', roleId: '2', roleName: 'Nhân viên bán hàng' },
      permissions: ROLE_PERMISSION_SETS.SALES_STAFF.permissions,
    });

    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return staffSession;
      if (path === '/stock-count-approvals/access') return { canDecide: false, canConfirmCost: false };
      if (path === '/staff-account-requests/access') return { canPropose: false, canDecide: false };
      throw new ApiRequestError(`Unexpected GET ${path}`, 404);
    });

    render(
      <MemoryRouter initialEntries={['/account']}>
        <SessionProvider>
          <AccountPage />
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Tài khoản nhân viên' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Vào khu vực làm việc' }).getAttribute('href')).toBe(
      '/management',
    );
    expect(screen.getByText(/Nhân viên bán hàng/)).toBeTruthy();
    expect(
      screen.getByText(/thu hồi toàn bộ phiên đang hoạt động trên mọi trình duyệt và thiết bị/i),
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Đơn hàng gần đây' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Khám phá sản phẩm' })).toBeNull();
  });

  it('presents a multi-area chooser for accounts holding both customer and staff permissions, and an honest no-task screen without redirect loops', async () => {
    const hybridSession = buildSession({
      user: { id: '33', username: 'hybrid_staff', roleId: '8' },
      permissions: ['UC02', 'UC03', 'UC09', 'UC16', 'UC20', 'UC21'],
    });

    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return hybridSession;
      if (path === '/customers/me') {
        return {
          id: '33',
          username: 'hybrid_staff',
          fullName: 'Trần Văn B',
          email: 'b@ecobike.test',
          emailVerified: true,
          phone: '0901234567',
          address: '10 Ái Nghĩa',
        };
      }
      if (path === '/customers/me/orders?page=1') {
        return { page: 1, pageSize: 10, total: 0, orders: [] };
      }
      if (path === '/stock-count-approvals/access') return { canDecide: false, canConfirmCost: false };
      if (path === '/staff-account-requests/access') return { canPropose: false, canDecide: false };
      throw new ApiRequestError(`Unexpected GET ${path}`, 404);
    });

    const firstRender = render(
      <MemoryRouter initialEntries={['/account']}>
        <SessionProvider>
          <AccountPage />
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Tài khoản & khu vực làm việc' }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Vào khu vực làm việc' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Đơn hàng gần đây' })).toBeTruthy();
    firstRender.unmount();

    // Zero-task FULL account renders clear explanation on /account instead of looping
    const bareSession = buildSession({
      user: { id: '44', username: 'bare_account', roleId: '99' },
      permissions: ['UC02', 'UC03'],
    });
    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return bareSession;
      if (path === '/stock-count-approvals/access') return { canDecide: false, canConfirmCost: false };
      if (path === '/staff-account-requests/access') return { canPropose: false, canDecide: false };
      throw new ApiRequestError(`Unexpected GET ${path}`, 404);
    });

    render(
      <MemoryRouter initialEntries={['/account']}>
        <SessionProvider>
          <PathTracker />
          <AccountPage />
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByText(/hiện chưa được cấp chức năng mua hàng hoặc nghiệp vụ quản lý nào/i),
    ).toBeTruthy();
    expect(screen.getByTestId('current-path').textContent).toBe('/account');
  });

  it('shows workspace groups in StoreHeader for staff and renders multi-group ManagementWorkspacePage', async () => {
    const managerSession = buildSession({
      user: { id: '50', username: 'mgr_demo', roleId: '6', roleName: 'Quản lý cửa hàng' },
      permissions: ROLE_PERMISSION_SETS.MANAGER.permissions,
    });

    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return managerSession;
      if (path === '/stock-count-approvals/access') return { canDecide: false, canConfirmCost: false };
      if (path === '/staff-account-requests/access') return { canPropose: false, canDecide: false };
      throw new ApiRequestError(`Unexpected GET ${path}`, 404);
    });

    render(
      <MemoryRouter initialEntries={['/management']}>
        <SessionProvider>
          <StoreHeader />
          <Routes>
            <Route path="/management" element={<ManagementLayout />}>
              <Route index element={<ManagementWorkspacePage />} />
            </Route>
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Khu vực làm việc' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Khu vực làm việc' }).getAttribute('href')).toBe(
      '/management',
    );
    const sidebar = document.getElementById('management-sidebar-nav');
    expect(sidebar).not.toBeNull();
    expect(within(sidebar!).getByRole('link', { name: 'Báo cáo doanh thu' })).toBeTruthy();
    expect(within(sidebar!).queryByRole('link', { name: 'Tổng quan Owner' })).toBeNull();
  });

  it('handles 5xx capability error with retry, shows forbidden state for customer on /management, enforces PASSWORD_CHANGE_ONLY, and ignores stale /access after switching user', async () => {
    const user = userEvent.setup();
    let failCountAccess = true;
    const ownerSession = buildSession({
      user: { id: '71', username: 'owner_u', roleId: '7' },
      permissions: ROLE_PERMISSION_SETS.OWNER.permissions,
    });

    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return ownerSession;
      if (path === '/stock-count-approvals/access') {
        if (failCountAccess) {
          throw new ApiRequestError('Service unavailable', 503);
        }
        return { canDecide: true, canConfirmCost: false };
      }
      if (path === '/staff-account-requests/access') return { canPropose: false, canDecide: true };
      throw new ApiRequestError(`Unexpected GET ${path}`, 404);
    });

    const retryView = render(
      <MemoryRouter initialEntries={['/management']}>
        <SessionProvider>
          <Routes>
            <Route path="/management" element={<ManagementLayout />}>
              <Route index element={<ManagementWorkspacePage />} />
            </Route>
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    const alertEl = await screen.findByRole('alert');
    expect(alertEl.textContent).toMatch(/Service unavailable/i);
    failCountAccess = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại kiểm tra phiên' }));
    expect(await screen.findByRole('heading', { name: 'Khu vực làm việc' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Mở duyệt kiểm kê/i })).toBeTruthy();
    retryView.unmount();

    // Customer-only account hitting /management sees clear forbidden state without blank screen
    const customerOnlySession = buildSession({
      user: { id: '88', username: 'cust_only', roleId: '1' },
      permissions: ['UC02', 'UC03', 'UC09', 'UC16'],
    });
    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return customerOnlySession;
      if (path === '/stock-count-approvals/access') return { canDecide: false, canConfirmCost: false };
      if (path === '/staff-account-requests/access') return { canPropose: false, canDecide: false };
      throw new ApiRequestError(`Unexpected GET ${path}`, 404);
    });

    const forbiddenView = render(
      <MemoryRouter initialEntries={['/management']}>
        <SessionProvider>
          <Routes>
            <Route path="/management" element={<ManagementLayout />}>
              <Route index element={<ManagementWorkspacePage />} />
            </Route>
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Không có quyền truy cập khu vực quản lý' }),
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Khu vực làm việc' })).toBeNull();
    forbiddenView.unmount();

    // PASSWORD_CHANGE_ONLY user opening /management is redirected to /change-password
    const limitedSession = buildSession({
      user: { id: '91', username: 'temp_staff', roleId: '2' },
      sessionScope: 'PASSWORD_CHANGE_ONLY',
      permissions: ['UC03'],
    });
    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return limitedSession;
      throw new ApiRequestError(`Unexpected GET ${path}`, 404);
    });

    const limitedView = render(
      <MemoryRouter initialEntries={['/management/orders']}>
        <SessionProvider>
          <PathTracker />
          <Routes>
            <Route path="/management" element={<ManagementLayout />}>
              <Route path="*" element={<ManagementNotFoundPage />} />
            </Route>
            <Route path="/change-password" element={<h1>Đổi mật khẩu bắt buộc</h1>} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Đổi mật khẩu bắt buộc' })).toBeTruthy();
    expect(screen.getByTestId('current-path').textContent).toBe('/change-password');
    limitedView.unmount();

    // Switching account within the SAME SessionProvider while stale /access is in flight
    let resolveStaleCaps: ((val: { canDecide: boolean; canConfirmCost: boolean }) => void) | undefined;
    let activeUser: 'A' | 'B' = 'A';
    requestJsonMock.mockImplementation((path: string) => {
      if (path === '/auth/me') {
        return Promise.resolve(
          activeUser === 'A'
            ? buildSession({
                user: { id: '101', username: 'old_owner', roleId: '7' },
                permissions: ROLE_PERMISSION_SETS.OWNER.permissions,
              })
            : buildSession({
                user: { id: '102', username: 'new_sales', roleId: '2' },
                permissions: ROLE_PERMISSION_SETS.SALES_STAFF.permissions,
              }),
        );
      }
      if (path === '/stock-count-approvals/access') {
        if (activeUser === 'A') {
          return new Promise((resolve) => {
            resolveStaleCaps = resolve;
          });
        }
        return Promise.resolve({ canDecide: false, canConfirmCost: false });
      }
      if (path === '/staff-account-requests/access') {
        return Promise.resolve({ canPropose: false, canDecide: activeUser === 'A' });
      }
      return Promise.reject(new ApiRequestError(`Unexpected ${path}`, 404));
    });

    function SessionSwitcherButton() {
      const { refreshSession } = useSession();
      return (
        <button type="button" onClick={() => void refreshSession({ force: true })}>
          Chuyển sang user B
        </button>
      );
    }

    function SwitchAccountHarness() {
      return (
        <>
          <SessionSwitcherButton />
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/management" element={<ManagementLayout />}>
              <Route index element={<ManagementWorkspacePage />} />
            </Route>
          </Routes>
        </>
      );
    }

    render(
      <MemoryRouter initialEntries={['/management']}>
        <SessionProvider>
          <SwitchAccountHarness />
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Đang tải quyền truy cập…')).toBeTruthy();
    await waitFor(() => expect(resolveStaleCaps).toBeTypeOf('function'));
    activeUser = 'B';
    await user.click(screen.getByRole('button', { name: 'Chuyển sang user B' }));

    // Late resolution for old user A must not leak owner count capabilities into user B workspace
    resolveStaleCaps!({ canDecide: true, canConfirmCost: false });
    expect(await screen.findByRole('heading', { name: 'Khu vực làm việc' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /duyệt kiểm kê/i })).toBeNull();
    expect(screen.getByRole('link', { name: 'Bán tại quầy (POS)' })).toBeTruthy();
  });

  it('opens mobile drawer with focus management, closes on Escape restoring focus, and renders friendly 404 pages', async () => {
    installMockMatchMedia(true);
    const user = userEvent.setup();
    const salesSession = buildSession({
      user: { id: '22', username: 'mobile_sales', roleId: '2' },
      permissions: ROLE_PERMISSION_SETS.SALES_STAFF.permissions,
    });

    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return salesSession;
      if (path === '/stock-count-approvals/access') return { canDecide: false, canConfirmCost: false };
      if (path === '/staff-account-requests/access') return { canPropose: false, canDecide: false };
      throw new ApiRequestError(`Unexpected GET ${path}`, 404);
    });

    render(
      <MemoryRouter initialEntries={['/management/non-existent-tool']}>
        <SessionProvider>
          <Routes>
            <Route path="/management" element={<ManagementLayout />}>
              <Route index element={<ManagementWorkspacePage />} />
              <Route path="*" element={<ManagementNotFoundPage />} />
            </Route>
            <Route path="*" element={<StoreNotFoundPage />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(
      await screen.findByRole('heading', { name: 'Trang quản lý không tồn tại' }),
    ).toBeTruthy();

    const menuButton = screen.getByRole('button', { name: 'Menu quản lý' });
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');

    await user.click(menuButton);
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');
    const drawerDialog = await screen.findByRole('dialog', { name: 'Menu khu vực làm việc' });
    const closeBtn = within(drawerDialog).getByRole('button', { name: 'Đóng menu' });
    await waitFor(() => expect(document.activeElement).toBe(closeBtn));

    const drawerLinks = within(drawerDialog).getAllByRole('link');
    const firstLink = drawerLinks[0];
    const lastLink = drawerLinks[drawerLinks.length - 1];
    firstLink.focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(lastLink);
    await user.tab();
    expect(document.activeElement).toBe(firstLink);
    expect(document.querySelector('.management-workspace')?.hasAttribute('inert')).toBe(true);

    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Menu khu vực làm việc' })).toBeNull(),
    );
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(document.activeElement).toBe(menuButton));
  });

  it('blocks a direct URL outside staff permissions without rendering an empty order list', async () => {
    const manager = buildSession({ permissions: ['UC02', 'UC03', 'UC46'] });
    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return manager;
      if (path === '/stock-count-approvals/access') return { canDecide: false, canConfirmCost: false };
      if (path === '/staff-account-requests/access') return { canPropose: false, canDecide: false };
      if (path === '/receipt-dispositions/access') return { canPropose: false, canDecide: false };
      throw new Error(`Unexpected request ${path}`);
    });
    render(<MemoryRouter initialEntries={['/management/orders']}>
      <SessionProvider><Routes>
        <Route path="/management" element={<ManagementLayout />}>
          <Route path="orders" element={<div>0 đơn</div>} />
        </Route>
      </Routes></SessionProvider>
    </MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Không có quyền truy cập trang này' })).toBeTruthy();
    expect(screen.queryByText('0 đơn')).toBeNull();
    expect(screen.getByRole('link', { name: 'Về khu vực làm việc' }).getAttribute('href')).toBe('/management');
  });

  it('renders StoreNotFoundPage with store header and safe workspace shortcut for staff', async () => {
    document.cookie = 'ecobike_session_hint=1; path=/';
    const salesSession = buildSession({
      user: { id: '25', username: 'store_404_staff', roleId: '2' },
      permissions: ROLE_PERMISSION_SETS.SALES_STAFF.permissions,
    });

    requestJsonMock.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return salesSession;
      throw new ApiRequestError(`Unexpected ${path}`, 404);
    });

    render(
      <MemoryRouter initialEntries={['/missing-public-route']}>
        <SessionProvider>
          <Routes>
            <Route path="*" element={<StoreNotFoundPage />} />
          </Routes>
        </SessionProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Đường dẫn không tồn tại' })).toBeTruthy();
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: /Khu vực làm việc/i }).length).toBeGreaterThanOrEqual(
        1,
      ),
    );
    expect(screen.getByRole('link', { name: 'Về trang chủ cửa hàng' }).getAttribute('href')).toBe(
      '/',
    );
  });
});
