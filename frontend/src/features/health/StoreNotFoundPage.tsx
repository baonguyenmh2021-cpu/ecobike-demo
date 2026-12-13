import { Link, useLocation } from 'react-router-dom';
import { useOptionalSession } from '../auth/session-context';
import { hasCandidateStaffPermissions } from '../management/management-navigation';
import StoreHeader from '../products/StoreHeader';
import '../products/products.css';

export default function StoreNotFoundPage() {
  const location = useLocation();
  const sessionCtx = useOptionalSession();
  const session = sessionCtx?.status === 'authenticated' ? sessionCtx.session : null;
  const isStaff = Boolean(session && hasCandidateStaffPermissions(session));

  return (
    <div className="store-page">
      <StoreHeader />
      <main className="store-main" style={{ paddingTop: 48 }}>
        <section
          aria-labelledby="store-404-title"
          style={{
            maxWidth: 680,
            padding: 28,
            border: '1px solid #d5dfd5',
            borderRadius: 6,
            background: '#ffffff',
          }}
        >
          <p className="eyebrow">404 · Không tìm thấy trang</p>
          <h1 id="store-404-title" style={{ margin: '8px 0 12px', color: '#173d32' }}>
            Đường dẫn không tồn tại
          </h1>
          <p style={{ margin: '0 0 20px', color: '#4f6356', lineHeight: 1.6 }}>
            Trang <code>{location.pathname}</code> không tồn tại hoặc đã thay đổi địa chỉ.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
            <Link
              to="/"
              className="primary-button"
              style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
            >
              Về trang chủ cửa hàng
            </Link>
            {isStaff && (
              <Link className="back-link" style={{ margin: 0 }} to="/management">
                Vào khu vực làm việc
              </Link>
            )}
            {session ? (
              <Link className="back-link" style={{ margin: 0 }} to="/account">
                Tài khoản
              </Link>
            ) : (
              <Link className="back-link" style={{ margin: 0 }} to="/products">
                Xem sản phẩm
              </Link>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
