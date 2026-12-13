import { Link, useLocation } from 'react-router-dom';

export default function ManagementNotFoundPage() {
  const location = useLocation();

  return (
    <main className="management-main">
      <div className="management-status-card" role="region" aria-labelledby="mgmt-404-title">
        <p className="eyebrow">Lỗi điều hướng · 404</p>
        <h1 id="mgmt-404-title">Trang quản lý không tồn tại</h1>
        <p>
          Đường dẫn <code>{location.pathname}</code> không khớp với chức năng nào trong khu vực vận hành EcoBike Manager.
        </p>
        <div className="management-status-actions">
          <Link className="primary-button" to="/management" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
            Về khu vực làm việc
          </Link>
          <Link className="management-inline-link" to="/account">
            Tài khoản nhân viên
          </Link>
          <Link className="management-inline-link" to="/">
            Về cửa hàng ↗
          </Link>
        </div>
      </div>
    </main>
  );
}
