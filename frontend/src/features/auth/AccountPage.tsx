import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getSession, logout, type AuthSession } from './auth.api';
import {staffApprovalAccess} from '../users/staff-approvals.api';
import { ApiRequestError } from '../../services/http-client';

export default function AccountPage() {
  const navigate = useNavigate();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [staffOwner,setStaffOwner]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    getSession().then(async (value) => {
      if (active) setSession(value);
      if(value.sessionScope==='FULL'){const access=await staffApprovalAccess();if(active)setStaffOwner(access.canDecide);}
    }).catch((cause) => {
      if (!active) return;
      if (cause instanceof ApiRequestError && cause.status === 401) {
        navigate('/login', { replace: true });
      } else {
        setError(cause instanceof Error ? cause.message : 'Không thể tải phiên.');
      }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [navigate]);

  async function signOut() {
    if (!session) return;
    setBusy(true);
    setError('');
    try {
      await logout(session.csrfToken);
      navigate('/login', { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể đăng xuất.');
      setBusy(false);
    }
  }

  return <main className="account-page">
    <nav><Link className="brand" to="/">ECOBIKE<span> / ÁI NGHĨA</span></Link></nav>
    <div className="account-content">
      <p className="eyebrow">Tài khoản</p>
      <h1>Thông tin phiên</h1>
      {loading && <p role="status">Đang tải phiên đăng nhập…</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {!loading && session && <section className="account-details">
        <p><span>Tên tài khoản</span><strong>{session.user.username}</strong></p>
        <p><span>Phạm vi phiên</span><strong>{session.sessionScope === 'FULL' ? 'Đầy đủ' : 'Chỉ đổi mật khẩu'}</strong></p>
        {session.permissions.includes('UC09') &&
          <p><span>Hồ sơ</span><Link to="/account/profile">Xem và cập nhật hồ sơ</Link></p>}
        {session.permissions.includes('UC16') &&
          <p><span>Đơn hàng</span><Link to="/account/orders">Xem lịch sử mua hàng</Link></p>}
        {session.permissions.includes('UC24') &&
          <p><span>Quản lý</span><Link to="/management/customers">Khách hàng tại quầy</Link></p>}
        {session.permissions.includes('UC49') &&
          <p><span>Phản hồi</span><Link to="/management/feedback">Quản lý phản hồi</Link></p>}
        {session.permissions.includes('UC20') &&
          <p><span>Bán hàng</span><Link to="/management/orders">Xử lý đơn online</Link></p>}
        {session.permissions.includes('UC28') &&
          <p><span>Kho</span><Link to="/management/inventory/reservations">Xuất hàng đã giữ</Link></p>}
        {session.permissions.includes('UC12') &&
          <p><span>Kế toán</span><Link to="/management/payments">Đối chiếu chuyển khoản</Link></p>}
        {session.sessionScope === 'FULL' && (staffOwner||session.permissions.includes('UC60')) &&
          <p><span>Đề xuất nhân sự</span><Link to="/management/staff-account-requests">Đề xuất và duyệt tài khoản đặc quyền</Link></p>}
        {session.sessionScope === 'FULL' && session.permissions.includes('UC60') &&
          <p><span>Nhân sự mới</span><Link to="/management/users/new">Tạo tài khoản nhân sự</Link></p>}
        {session.sessionScope === 'FULL' && session.permissions.includes('UC62') &&
          <p><span>Quản trị</span><Link to="/management/users">Quản lý trạng thái tài khoản</Link></p>}
        {session.sessionScope === 'FULL' && session.permissions.includes('UC61') &&
          <p><span>Quyền</span><Link to="/management/rbac-changes">Đề xuất, duyệt và áp dụng quyền</Link></p>}
        {session.sessionScope === 'FULL' && session.permissions.includes('UC61') &&
          <p><span>Phân quyền</span><Link to="/management/rbac">Tra cứu vai trò và quyền</Link></p>}
        {session.sessionScope === 'FULL' && session.permissions.includes('UC64') &&
          <p><span>Nhật ký</span><Link to="/management/audit-logs">Xem nhật ký hệ thống</Link></p>}
        {session.sessionScope === 'PASSWORD_CHANGE_ONLY' &&
          <p role="status">Tài khoản cần đổi mật khẩu tạm trước khi dùng các chức năng khác. <Link to="/change-password">Đổi mật khẩu ngay</Link>.</p>}
        <button className="primary-button" disabled={busy} onClick={() => void signOut()}>
          {busy ? 'Đang đăng xuất…' : 'Đăng xuất trên tất cả thiết bị'}
        </button>
      </section>}
      {!loading && !session && !error && <p>Không có phiên đăng nhập.</p>}
    </div>
  </main>;
}
