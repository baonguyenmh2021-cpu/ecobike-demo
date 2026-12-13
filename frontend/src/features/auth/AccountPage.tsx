import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestJson } from '../../services/http-client';
import CustomerAccountLayout from '../customers/CustomerAccountLayout';
import { getCustomerProfile, type CustomerProfile } from '../customers/customers.api';
import { money } from '../products/products.api';
import { staffApprovalAccess } from '../users/staff-approvals.api';
import type { AuthSession } from './auth.api';
import { useOptionalSession } from './session-context';

interface RecentOrderSummary {
  code: string;
  status: string;
  paymentStatus: string;
  total: string;
  placedAt: string;
  itemCount: number;
  invoiceCode: string | null;
}

interface RecentOrdersResponse {
  page: number;
  pageSize: number;
  total: number;
  orders: RecentOrderSummary[];
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  PLACED: 'Đã đặt',
  CONFIRMED: 'Đã xác nhận',
  PROCESSING: 'Đang xử lý',
  SHIPPED: 'Đang giao',
  DELIVERED: 'Đã giao',
  COMPLETED: 'Hoàn tất',
  CANCELED: 'Đã hủy',
  CANCEL_REQUESTED: 'Chờ hoàn tiền để hủy',
};

function OrdersTaskIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </svg>
  );
}

function ProfileTaskIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.8-3.6 4.7-5 8-5s6.2 1.4 8 5" />
    </svg>
  );
}

function WarrantyTaskIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3 4 7v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V7l-8-4z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function SecurityTaskIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function AccountOverviewContent({
  session,
  profile,
  onProfileLoaded,
}: {
  session: AuthSession;
  profile: CustomerProfile | null;
  onProfileLoaded: (value: CustomerProfile | null) => void;
}) {
  const sessionCtx = useOptionalSession();
  const handleAuthError = sessionCtx?.handleAuthError;
  const isFull = session.sessionScope === 'FULL';
  const canReadProfile = isFull && session.permissions.includes('UC09');
  const canReadOrders = isFull && session.permissions.includes('UC16');
  const isStaffMember =
    isFull && session.permissions.some((code) => Number(code.slice(2)) >= 20);

  const [orders, setOrders] = useState<RecentOrderSummary[]>([]);
  const [totalOrders, setTotalOrders] = useState<number | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(canReadOrders);
  const [ordersError, setOrdersError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [staffOwner, setStaffOwner] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const loadData = useCallback(async (isCurrent: () => boolean) => {
    if (!isFull) {
      setOrdersLoading(false);
      return;
    }

    if (canReadOrders) {
      setOrdersLoading(true);
      setOrdersError('');
    }
    if (canReadProfile) {
      setProfileError('');
    }

    const tasks: Promise<void>[] = [];

    if (canReadProfile) {
      tasks.push(
        getCustomerProfile()
          .then((result) => {
            if (!isCurrent()) return;
            onProfileLoaded(result);
          })
          .catch((cause) => {
            if (!isCurrent()) return;
            if (handleAuthError?.(cause)) return;
            setProfileError(
              cause instanceof Error ? cause.message : 'Không thể tải thông tin hồ sơ.',
            );
          }),
      );
    }

    if (canReadOrders) {
      tasks.push(
        requestJson<RecentOrdersResponse>('/customers/me/orders?page=1')
          .then((result) => {
            if (!isCurrent()) return;
            setOrders(result.orders.slice(0, 3));
            setTotalOrders(result.total);
          })
          .catch((cause) => {
            if (!isCurrent()) return;
            if (handleAuthError?.(cause)) return;
            setOrders([]);
            setTotalOrders(null);
            setOrdersError(
              cause instanceof Error ? cause.message : 'Không thể tải đơn hàng gần đây.',
            );
          })
          .finally(() => {
            if (!isCurrent()) return;
            setOrdersLoading(false);
          }),
      );
    }

    if (isStaffMember) {
      tasks.push(
        staffApprovalAccess()
          .then((access) => {
            if (!isCurrent()) return;
            setStaffOwner(access.canDecide);
          })
          .catch(() => {
            if (!isCurrent()) return;
            setStaffOwner(false);
          }),
      );
    }

    await Promise.all(tasks);
  }, [isFull, canReadOrders, canReadProfile, isStaffMember, onProfileLoaded, handleAuthError]);

  useEffect(() => {
    // A superseded account/retry must not publish data or revoke the live session.
    let active = true;
    void loadData(() => active);
    return () => { active = false; };
  }, [loadData, retryCount]);

  if (!isFull) {
    return (
      <section className="customer-panel" aria-label="Yêu cầu đổi mật khẩu tạm">
        <div role="status" className="form-error">
          <p>
            Tài khoản <strong>{session.user.username}</strong> đang dùng mật khẩu tạm thời (phạm vi chỉ đổi mật khẩu). Hãy cập nhật mật khẩu mới trước khi sử dụng các chức năng mua hàng và quản lý.
          </p>
        </div>
        <Link
          to="/change-password"
          className="primary-button"
          style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
        >
          Đổi mật khẩu ngay
        </Link>
      </section>
    );
  }

  const missingContact =
    canReadProfile &&
    profile &&
    (!profile.email || !profile.emailVerified || !profile.phone);

  const hasManagementLinks =
    staffOwner ||
    session.permissions.includes('UC60') ||
    session.permissions.includes('UC62') ||
    session.permissions.includes('UC61') ||
    session.permissions.includes('UC64') ||
    session.permissions.includes('UC24') ||
    session.permissions.includes('UC49') ||
    session.permissions.includes('UC20') ||
    session.permissions.includes('UC28') ||
    session.permissions.includes('UC12');

  return (
    <>
      {missingContact && (
        <div className="customer-notice-warn" role="status">
          <p>
            Thông tin liên hệ của bạn chưa đầy đủ ({!profile.email || !profile.emailVerified ? 'chưa có email đã xác minh' : 'chưa có số điện thoại'}). Bạn vẫn mua hàng bình thường, nhưng nên bổ sung để nhận thông báo đơn hàng và bảo hành thuận tiện hơn.
          </p>
          <Link className="customer-text-link" to="/account/profile">
            Cập nhật liên hệ
          </Link>
        </div>
      )}

      {profileError && (
        <div role="alert" className="form-error">
          <p>{profileError}</p>
        </div>
      )}

      <div className="customer-task-grid">
        {canReadOrders && (
          <section className="customer-task-panel" aria-labelledby="overview-orders-title">
            <div className="customer-task-top">
              <div className="customer-task-icon">
                <OrdersTaskIcon />
              </div>
              <div>
                <h2 id="overview-orders-title">Đơn mua của tôi</h2>
                <p>
                  {totalOrders === null
                    ? 'Theo dõi trạng thái xử lý, giao hàng, hóa đơn và yêu cầu hủy hoặc đổi trả.'
                    : `Hiện có ${totalOrders} đơn hàng gắn với tài khoản của bạn.`}
                </p>
              </div>
            </div>
            <div className="customer-task-meta">
              <Link className="customer-text-link" to="/account/orders">
                Xem lịch sử mua hàng →
              </Link>
              <Link className="customer-text-link" to="/track-order">
                Tra cứu theo mã
              </Link>
            </div>
          </section>
        )}

        {canReadProfile && (
          <section className="customer-task-panel" aria-labelledby="overview-profile-title">
            <div className="customer-task-top">
              <div className="customer-task-icon">
                <ProfileTaskIcon />
              </div>
              <div>
                <h2 id="overview-profile-title">Hồ sơ &amp; liên hệ</h2>
                <p>
                  {profile
                    ? `${profile.email ?? 'Chưa có email'} · ${profile.phone ?? 'Chưa có SĐT'}`
                    : 'Cập nhật họ tên và xác minh email đăng nhập.'}
                </p>
                <p>Địa chỉ giao hàng được nhập và lưu theo từng đơn đặt hàng.</p>
              </div>
            </div>
            <div className="customer-task-meta">
              <Link className="customer-text-link" to="/account/profile">
                Xem và cập nhật hồ sơ
              </Link>
            </div>
          </section>
        )}

        <section className="customer-task-panel" aria-labelledby="overview-warranty-title">
          <div className="customer-task-top">
            <div className="customer-task-icon">
              <WarrantyTaskIcon />
            </div>
            <div>
              <h2 id="overview-warranty-title">Bảo hành &amp; hậu mãi</h2>
              <p>Kiểm tra thời hạn bảo hành theo số khung xe, gửi yêu cầu bảo hành hoặc đổi trả.</p>
            </div>
          </div>
          <div className="customer-task-meta">
            <Link className="customer-text-link" to="/warranty/lookup">
              Tra cứu bảo hành →
            </Link>
            <Link className="customer-text-link" to="/returns/new">
              Yêu cầu đổi trả
            </Link>
          </div>
        </section>

        <section className="customer-task-panel" aria-labelledby="overview-security-title">
          <div className="customer-task-top">
            <div className="customer-task-icon">
              <SecurityTaskIcon />
            </div>
            <div>
              <h2 id="overview-security-title">Bảo mật tài khoản</h2>
              <p>
                Phiên đăng nhập có hiệu lực đến{' '}
                {new Date(session.expiresAt).toLocaleString('vi-VN')}.
              </p>
            </div>
          </div>
          <div className="customer-task-meta">
            <Link className="customer-text-link" to="/change-password">
              Đổi mật khẩu →
            </Link>
          </div>
        </section>
      </div>

      {canReadOrders && (
        <section className="customer-panel" aria-labelledby="recent-orders-title">
          <div className="customer-panel-head">
            <h2 id="recent-orders-title">Đơn hàng gần đây</h2>
            <Link className="customer-text-link" to="/account/orders">
              Xem tất cả đơn mua →
            </Link>
          </div>

          {ordersLoading && (
            <div role="status" aria-label="Đang tải đơn hàng gần đây">
              <div className="customer-skeleton-line" style={{ width: '55%', marginBottom: 10 }} />
              <div className="customer-skeleton-line" style={{ width: '80%' }} />
            </div>
          )}

          {!ordersLoading && ordersError && (
            <div role="alert" className="form-error">
              <p>{ordersError}</p>
              <button
                type="button"
                className="secondary-button-inline"
                onClick={() => setRetryCount((value) => value + 1)}
              >
                Thử lại tải đơn hàng
              </button>
            </div>
          )}

          {!ordersLoading && !ordersError && orders.length === 0 && (
            <div className="customer-empty">
              <p>Bạn chưa có đơn hàng nào trên tài khoản này.</p>
              <Link
                className="primary-button"
                to="/products"
                style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
              >
                Khám phá sản phẩm
              </Link>
            </div>
          )}

          {!ordersLoading && !ordersError && orders.length > 0 && (
            <div className="customer-recent-list">
              {orders.map((order) => (
                <article key={order.code} className="customer-recent-row">
                  <div>
                    <strong>{order.code}</strong>
                    <small>{new Date(order.placedAt).toLocaleString('vi-VN')}</small>
                  </div>
                  <div>
                    <span className="customer-status-badge">
                      {ORDER_STATUS_LABELS[order.status] ?? order.status}
                    </span>
                    <small>{order.itemCount} sản phẩm</small>
                  </div>
                  <div>
                    <strong>{money(Number(order.total))}</strong>
                    <small>
                      {order.invoiceCode ? `Hóa đơn ${order.invoiceCode}` : 'Chưa phát hành hóa đơn'}
                    </small>
                  </div>
                  <Link
                    className="customer-text-link"
                    to={`/account/orders/${encodeURIComponent(order.code)}`}
                  >
                    Xem chi tiết
                  </Link>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {hasManagementLinks && (
        <section className="customer-panel" aria-labelledby="staff-links-title">
          <div className="customer-panel-head">
            <h2 id="staff-links-title">Khu vực vận hành cửa hàng</h2>
          </div>
          <div className="customer-staff-links">
            {session.permissions.includes('UC24') && (
              <div className="customer-staff-link">
                <span>Khách hàng</span>
                <Link className="customer-text-link" to="/management/customers">
                  Khách hàng tại quầy
                </Link>
              </div>
            )}
            {session.permissions.includes('UC49') && (
              <div className="customer-staff-link">
                <span>Phản hồi</span>
                <Link className="customer-text-link" to="/management/feedback">
                  Quản lý phản hồi
                </Link>
              </div>
            )}
            {session.permissions.includes('UC20') && (
              <div className="customer-staff-link">
                <span>Bán hàng</span>
                <Link className="customer-text-link" to="/management/orders">
                  Xử lý đơn online
                </Link>
              </div>
            )}
            {session.permissions.includes('UC28') && (
              <div className="customer-staff-link">
                <span>Kho</span>
                <Link className="customer-text-link" to="/management/inventory/reservations">
                  Xuất hàng đã giữ
                </Link>
              </div>
            )}
            {session.permissions.includes('UC12') && (
              <div className="customer-staff-link">
                <span>Kế toán</span>
                <Link className="customer-text-link" to="/management/payments">
                  Đối chiếu chuyển khoản
                </Link>
              </div>
            )}
            {(staffOwner || session.permissions.includes('UC60')) && (
              <div className="customer-staff-link">
                <span>Đề xuất nhân sự</span>
                <Link className="customer-text-link" to="/management/staff-account-requests">
                  Đề xuất và duyệt tài khoản đặc quyền
                </Link>
              </div>
            )}
            {session.permissions.includes('UC60') && (
              <div className="customer-staff-link">
                <span>Nhân sự mới</span>
                <Link className="customer-text-link" to="/management/users/new">
                  Tạo tài khoản nhân sự
                </Link>
              </div>
            )}
            {session.permissions.includes('UC62') && (
              <div className="customer-staff-link">
                <span>Quản trị</span>
                <Link className="customer-text-link" to="/management/users">
                  Quản lý trạng thái tài khoản
                </Link>
              </div>
            )}
            {session.permissions.includes('UC61') && (
              <div className="customer-staff-link">
                <span>Quyền</span>
                <Link className="customer-text-link" to="/management/rbac-changes">
                  Đề xuất, duyệt và áp dụng quyền
                </Link>
              </div>
            )}
            {session.permissions.includes('UC61') && (
              <div className="customer-staff-link">
                <span>Phân quyền</span>
                <Link className="customer-text-link" to="/management/rbac">
                  Tra cứu vai trò và quyền
                </Link>
              </div>
            )}
            {session.permissions.includes('UC64') && (
              <div className="customer-staff-link">
                <span>Nhật ký</span>
                <Link className="customer-text-link" to="/management/audit-logs">
                  Xem nhật ký hệ thống
                </Link>
              </div>
            )}
          </div>
        </section>
      )}
    </>
  );
}

export default function AccountPage() {
  const sessionCtx = useOptionalSession();
  const handleAuthError = sessionCtx?.handleAuthError;
  const activeUserId = sessionCtx?.session?.user.id ?? null;
  const [profile, setProfile] = useState<CustomerProfile | null>(null);

  useEffect(() => {
    setProfile(null);
  }, [activeUserId]);

  return (
    <CustomerAccountLayout
      eyebrow="Trung tâm tài khoản"
      title="Tài khoản của tôi"
      subtitle={
        profile
          ? `Xin chào, ${profile.fullName}. Theo dõi đơn mua, thông tin liên hệ và bảo mật tài khoản tại đây.`
          : 'Theo dõi đơn mua, thông tin liên hệ và bảo mật tài khoản tại đây.'
      }
      displayName={profile?.fullName}
    >
      {(session) => (
        <AccountOverviewContent
          session={session}
          profile={profile}
          onProfileLoaded={setProfile}
        />
      )}
    </CustomerAccountLayout>
  );
}
