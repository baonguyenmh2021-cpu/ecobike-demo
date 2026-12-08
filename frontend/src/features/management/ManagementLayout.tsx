import {staffApprovalAccess} from '../users/staff-approvals.api';
import {countOwnerAccess} from '../stock-counts/stock-count-approvals.api';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { getSession, type AuthSession } from '../auth/auth.api';
import { ApiRequestError } from '../../services/http-client';
import './management.css';

export default function ManagementLayout() {
  const navigate = useNavigate();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [staffOwner,setStaffOwner]=useState(false);
  const [countOwner,setCountOwner]=useState(false);
  const [countAccountant,setCountAccountant]=useState(false);

  useEffect(() => {
    let active = true;
    getSession().then(async (value) => {
      const [access,staff]=value.sessionScope==='FULL'?await Promise.all([countOwnerAccess(),staffApprovalAccess()]):[{canDecide:false,canConfirmCost:false},{canDecide:false,canPropose:false}];
      if (!active) return;
      if (!staff.canDecide && !access.canDecide && !access.canConfirmCost && !value.permissions.includes('UC60') && !value.permissions.includes('UC61') && !value.permissions.includes('UC64') && !value.permissions.includes('UC62') && !value.permissions.includes('UC46') && !value.permissions.includes('UC44') && !value.permissions.includes('UC52') && !value.permissions.includes('UC53') && !value.permissions.includes('UC24') && !value.permissions.includes('UC49') &&
        !value.permissions.includes('UC20') && !value.permissions.includes('UC30') && !value.permissions.includes('UC28') && !value.permissions.includes('UC29') && !value.permissions.includes('UC31') && !value.permissions.includes('UC27') && !value.permissions.includes('UC47') && !value.permissions.includes('UC26') &&
        !value.permissions.includes('UC12') && !value.permissions.includes('UC42') &&
        !value.permissions.includes('UC22') && !value.permissions.includes('UC39') &&
        !value.permissions.includes('UC40') && !value.permissions.includes('UC43') && !value.permissions.includes('UC38') && !value.permissions.includes('UC32') && !value.permissions.includes('UC50') && !value.permissions.includes('UC58') && !value.permissions.includes('UC55') && !value.permissions.includes('UC48') && !value.permissions.includes('UC23') && !value.permissions.includes('UC21') && !value.permissions.includes('UC56') && !value.permissions.includes('UC25') && !value.permissions.includes('UC51') && !value.permissions.includes('UC57') && !value.permissions.includes('UC33') && !value.permissions.includes('UC34') && !value.permissions.includes('UC35') && !value.permissions.includes('UC36') && !value.permissions.includes('UC37') && !value.permissions.includes('UC41') && !value.permissions.includes('UC54') && !value.permissions.includes('UC59')) {
        setError('Tài khoản không có quyền truy cập quản lý.'); return;
      }
      setStaffOwner(staff.canDecide);setCountOwner(access.canDecide);setCountAccountant(access.canConfirmCost);
      setSession(value);
    }).catch((cause) => {
      if (!active) return;
      if (cause instanceof ApiRequestError && cause.status === 401) {
        navigate('/login', { replace: true });
      } else { setError(cause instanceof Error ? cause.message : 'Không thể tải phiên.'); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [navigate]);

  return <div className="management-layout">
    <aside className="management-sidebar">
      <Link className="brand" to="/">ECOBIKE<span> / ÁI NGHĨA</span></Link>
      <p className="management-nav-label">Vận hành cửa hàng</p>
      <nav aria-label="Quản lý">
        {(staffOwner||session?.permissions.includes('UC60')) && <NavLink to="/management/staff-account-requests" className={({isActive})=>isActive?'active':''}>Đề xuất tài khoản</NavLink>}
        {session?.permissions.includes('UC60') && <NavLink to="/management/users/new" className={({isActive})=>isActive?'active':''}>Tạo nhân sự</NavLink>}
        {session?.permissions.includes('UC61') && <NavLink to="/management/rbac-changes" className={({isActive})=>isActive?'active':''}>Thay đổi phân quyền</NavLink>}
        {session?.permissions.includes('UC61') && <NavLink to="/management/rbac" className={({isActive})=>isActive?'active':''}>Vai trò và phân quyền</NavLink>}
        {session?.permissions.includes('UC64') && <NavLink to="/management/audit-logs" className={({isActive})=>isActive?'active':''}>Nhật ký hệ thống</NavLink>}
        {session?.permissions.includes('UC62') && <NavLink end to="/management/users" className={({isActive})=>isActive?'active':''}>Tài khoản</NavLink>}
        {session?.permissions.includes('UC46') && <NavLink to="/management/employees" className={({isActive})=>isActive?'active':''}>Nhân viên</NavLink>}
        {session?.permissions.includes('UC54') && <NavLink to="/management/dashboard" className={({isActive})=>isActive?'active':''}>Tổng quan Owner</NavLink>}
        {session?.permissions.includes('UC59') && <NavLink to="/management/reports/profit" className={({isActive})=>isActive?'active':''}>Báo cáo lợi nhuận</NavLink>}
        {(session?.permissions.includes('UC41') || session?.permissions.includes('UC44') || session?.permissions.includes('UC59')) && <NavLink to="/management/expenses" className={({isActive})=>isActive?'active':''}>Chi phí vận hành</NavLink>}
        {session?.permissions.includes('UC53') && <NavLink to="/management/inventory-report" className={({isActive})=>isActive?'active':''}>Báo cáo tồn kho</NavLink>}
        {session?.permissions.includes('UC52') && <NavLink to="/management/revenue-report" className={({isActive})=>isActive?'active':''}>Báo cáo doanh thu</NavLink>}
        {session?.permissions.includes('UC44') && <NavLink to="/management/finance-report" className={({isActive})=>isActive?'active':''}>Tài chính nội bộ</NavLink>}
        {session?.permissions.includes('UC50') && <NavLink to="/management/purchase-approvals" className={({isActive})=>isActive?'active':''}>Duyệt đơn nhập</NavLink>}
        {session?.permissions.includes('UC58') && <><NavLink to="/management/large-purchase-approvals" className={({isActive})=>isActive?'active':''}>Duyệt đơn lớn</NavLink><NavLink to="/management/purchase-budgets" className={({isActive})=>isActive?'active':''}>Ngân sách nhập</NavLink></>}
        {session?.permissions.includes('UC31') && <NavLink to="/management/purchase-orders" className={({isActive})=>isActive?'active':''}>Đặt hàng nhập</NavLink>}
        {session?.permissions.includes('UC27') && <NavLink to="/management/goods-receipts" className={({isActive})=>isActive?'active':''}>Nhận hàng & QC</NavLink>}
        {session?.permissions.includes('UC40') && <NavLink to="/management/receipt-debts" className={({isActive})=>isActive?'active':''}>Đối chiếu nợ nhập</NavLink>}
        {session?.permissions.includes('UC47') && <NavLink to="/management/suppliers" className={({isActive})=>isActive?'active':''}>Nhà cung cấp</NavLink>}
        {session?.permissions.includes('UC21') && <NavLink to="/management/pos" className={({isActive})=>isActive?'active':''}>Bán tại quầy (POS)</NavLink>}
        {(session?.permissions.includes('UC25') || session?.permissions.includes('UC51') || session?.permissions.includes('UC57')) && <NavLink to="/management/returns" className={({isActive})=>isActive?'active':''}>Đổi trả &amp; QC</NavLink>}
        {(session?.permissions.includes('UC33') || session?.permissions.includes('UC34') || session?.permissions.includes('UC57')) && <NavLink to="/management/warranties" className={({isActive})=>isActive?'active':''}>Bảo hành</NavLink>}
        {(session?.permissions.includes('UC35') || session?.permissions.includes('UC36') || session?.permissions.includes('UC37')) && <NavLink to="/management/repairs" className={({isActive})=>isActive?'active':''}>Sửa chữa</NavLink>}
        {session?.permissions.includes('UC57') && <NavLink to="/management/after-sales-exceptions" className={({isActive})=>isActive?'active':''}>Ngoại lệ hậu mãi</NavLink>}
        {session?.permissions.includes('UC56') && <NavLink to="/management/discount-exceptions" className={({isActive})=>isActive?'active':''}>Duyệt giảm giá</NavLink>}
        {session?.permissions.includes('UC48') && <NavLink to="/management/promotions" className={({isActive})=>isActive?'active':''}>Khuyến mãi</NavLink>}
        {session?.permissions.includes('UC23') && <NavLink to="/management/promotions/quote" className={({isActive})=>isActive?'active':''}>Kiểm tra khuyến mãi</NavLink>}
        {session?.permissions.includes('UC55') && <NavLink to="/management/pricing" className={({isActive})=>isActive?'active':''}>Duyệt giá & SKU</NavLink>}
        {session?.permissions.includes('UC26') && <NavLink to="/management/products" className={({isActive})=>isActive?'active':''}>Dữ liệu kỹ thuật SKU</NavLink>}
        {countOwner && <NavLink to="/management/stock-count-approvals" className={({isActive})=>isActive?'active':''}>Duyệt kiểm kê</NavLink>}
        {countAccountant && <NavLink to="/management/stock-count-costs" className={({isActive})=>isActive?'active':''}>Giá vốn kiểm kê</NavLink>}
        {session?.permissions.includes('UC30') && <NavLink to="/management/stock-counts" className={({isActive})=>isActive?'active':''}>Kiểm kê kho</NavLink>}
        {session?.permissions.includes('UC29') && <NavLink to="/management/inventory/alerts" className={({isActive})=>isActive?'active':''}>Cảnh báo tồn</NavLink>}
        {session?.permissions.includes('UC32') && <NavLink to="/management/shipments" className={({isActive})=>isActive?'active':''}>Vận chuyển</NavLink>}
        {session?.permissions.includes('UC38') && <NavLink to="/management/accounting/invoices"
          className={({isActive})=>isActive?'active':''}>Hóa đơn</NavLink>}
        {session?.permissions.includes('UC43') && <NavLink to="/management/cash"
          className={({isActive})=>isActive?'active':''}>Sổ thu chi</NavLink>}
        {session?.permissions.includes('UC24') && <NavLink to="/management/customers"
          className={({ isActive }) => isActive ? 'active' : ''}>Khách hàng</NavLink>}
        {session?.permissions.includes('UC49') && <NavLink to="/management/feedback"
          className={({ isActive }) => isActive ? 'active' : ''}>Phản hồi</NavLink>}
        {session?.permissions.includes('UC20') && <NavLink to="/management/orders"
          className={({ isActive }) => isActive ? 'active' : ''}>Đơn online</NavLink>}
        {session?.permissions.includes('UC28') && <NavLink to="/management/inventory/reservations"
          className={({ isActive }) => isActive ? 'active' : ''}>Xuất kho</NavLink>}
        {session?.permissions.includes('UC12') && <NavLink to="/management/payments"
          className={({ isActive }) => isActive ? 'active' : ''}>Thanh toán</NavLink>}
        {session?.permissions.includes('UC42') && <NavLink to="/management/refunds"
          className={({ isActive }) => isActive ? 'active' : ''}>Hoàn tiền</NavLink>}
        {session?.permissions.includes('UC22') && <NavLink to="/management/invoices/new"
          className={({ isActive }) => isActive ? 'active' : ''}>Chứng từ</NavLink>}
        {session?.permissions.includes('UC39') && <NavLink to="/management/reconciliations"
          className={({ isActive }) => isActive ? 'active' : ''}>Đối soát</NavLink>}
        {session?.permissions.includes('UC40') && <NavLink to="/management/debts"
          className={({ isActive }) => isActive ? 'active' : ''}>Công nợ</NavLink>}
      </nav>
      <Link className="management-back" to="/account">Tài khoản của tôi ↗</Link>
    </aside>
    <div className="management-workspace">
      <header className="management-header">
        <span>Quản lý EcoBike</span>
        <span>{session?.user.username ?? 'Nhân viên'}</span>
      </header>
      {loading && <main className="management-main"><p role="status">Đang tải quyền truy cập…</p></main>}
      {error && <main className="management-main"><p role="alert" className="form-error">{error}</p></main>}
      {session && <Outlet context={session} />}
    </div>
  </div>;
}
