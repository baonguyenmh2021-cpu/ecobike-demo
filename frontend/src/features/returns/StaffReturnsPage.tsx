import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { money } from '../products/products.api';
import {
  checkReturnEligibility,
  createStaffReturn,
  listStaffReturns,
  type ReturnEligibility,
  type StaffReturnListResponse,
} from './returns.api';
import './returns.css';

const statusOptions = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'REQUESTED', label: 'Mới yêu cầu (REQUESTED)' },
  { value: 'RECEIVED_PENDING_APPROVAL', label: 'Đã nhận cách ly, chờ duyệt' },
  { value: 'APPROVED', label: 'Đã duyệt, chờ nhận/QC' },
  { value: 'COMPLETED', label: 'Hoàn tất đổi trả (COMPLETED)' },
  { value: 'REJECTED', label: 'Từ chối (REJECTED)' },
];

export default function StaffReturnsPage() {
  const session = useOutletContext<AuthSession>();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<StaffReturnListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [lookupCode, setLookupCode] = useState('');
  const [eligibility, setEligibility] = useState<ReturnEligibility | null>(null);
  const [selectedItemId, setSelectedItemId] = useState('');
  const [requestType, setRequestType] = useState<'RETURN' | 'EXCHANGE'>('RETURN');
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);
  const createKey = useRef<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await listStaffReturns(page, status, search);
      setData(res);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tải danh sách đổi trả.');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [page, status, search]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  async function lookupOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError('');
    setEligibility(null);
    try {
      const res = await checkReturnEligibility(lookupCode.trim());
      setEligibility(res);
      const first = res.items.find((i) => i.remainingQty > 0);
      setSelectedItemId(first?.orderItemId ?? '');
      setQuantity(1);
      createKey.current = null;
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : 'Không tìm thấy đơn đủ điều kiện.');
    }
  }

  async function submitCounterReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!eligibility || !selectedItemId) return;
    setCreating(true);
    setCreateError('');
    try {
      createKey.current ??= crypto.randomUUID();
      const created = await createStaffReturn(
        {
          orderId: eligibility.orderId,
          orderItemId: selectedItemId,
          quantity,
          requestType,
          reason: reason.trim(),
        },
        session.csrfToken,
        createKey.current,
      );
      navigate(`/management/returns/${created.id}`);
    } catch (cause) {
      setCreateError(cause instanceof Error ? cause.message : 'Không thể lập yêu cầu đổi trả.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <main className="management-main">
      <div className="management-title-row">
        <div>
          <p className="eyebrow">Hậu mãi / Đổi trả (UC25 · UC51)</p>
          <h1>Quản lý đổi trả & kiểm tra hàng trả</h1>
        </div>
        <div className="returns-actions-row">
          {data?.capabilities.canReceive && (
            <button
              type="button"
              className="primary-button"
              onClick={() => setShowCreate((prev) => !prev)}
            >
              {showCreate ? 'Đóng biểu mẫu tại quầy' : 'Lập đổi trả tại quầy (UC25)'}
            </button>
          )}
          {data && <span className="management-count">{data.total} phiếu</span>}
        </div>
      </div>

      {showCreate && (
        <section className="management-section returns-card" aria-label="Tạo yêu cầu đổi trả tại quầy">
          <h2>Lập yêu cầu đổi trả từ đơn đã giao / POS</h2>
          {createError && (
            <p role="alert" className="form-error">
              {createError}
            </p>
          )}
          <form className="returns-toolbar" onSubmit={(e) => void lookupOrder(e)}>
            <label htmlFor="staff-return-order-code">
              Mã đơn hàng (ORD / POS)
              <input
                id="staff-return-order-code"
                required
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value)}
                placeholder="VD: POS3580"
              />
            </label>
            <button type="submit" className="returns-secondary-button">
              Tải dòng hàng đơn
            </button>
          </form>

          {eligibility && (
            <form className="management-form" onSubmit={(e) => void submitCounterReturn(e)}>
              <p>
                Đơn <strong>{eligibility.orderCode}</strong> ({eligibility.channel}) · Trạng thái{' '}
                <strong>{eligibility.orderStatus}</strong> ·{' '}
                {eligibility.withinReturnWindow
                  ? `Trong hạn ${eligibility.returnWindowDays} ngày`
                  : `Ngoài hạn ${eligibility.returnWindowDays} ngày`}
              </p>

              <label htmlFor="staff-return-item">Chọn sản phẩm trả</label>
              <select
                id="staff-return-item"
                required
                value={selectedItemId}
                onChange={(e) => {
                  createKey.current = null;
                  setSelectedItemId(e.target.value);
                  setQuantity(1);
                }}
              >
                {eligibility.items.map((item) => (
                  <option
                    key={item.orderItemId}
                    value={item.orderItemId}
                    disabled={item.remainingQty <= 0}
                  >
                    {item.sku} — {item.name} (còn {item.remainingQty}
                    {item.frameNumber ? `, khung ${item.frameNumber}` : ''})
                  </option>
                ))}
              </select>

              <label htmlFor="staff-return-type">Loại phiếu</label>
              <select
                id="staff-return-type"
                value={requestType}
                onChange={(e) => {
                  createKey.current = null;
                  setRequestType(e.target.value as 'RETURN' | 'EXCHANGE');
                }}
              >
                <option value="RETURN">Trả hàng hoàn tiền</option>
                <option value="EXCHANGE">Đổi hàng</option>
              </select>

              <label htmlFor="staff-return-qty">Số lượng</label>
              <input
                id="staff-return-qty"
                type="number"
                min={1}
                max={
                  eligibility.items.find((i) => i.orderItemId === selectedItemId)?.remainingQty ?? 1
                }
                required
                value={quantity}
                onChange={(e) => {
                  createKey.current = null;
                  setQuantity(Math.max(1, Number(e.target.value) || 1));
                }}
              />

              <label htmlFor="staff-return-reason">Lý do đổi trả</label>
              <textarea
                id="staff-return-reason"
                required
                minLength={5}
                value={reason}
                onChange={(e) => {
                  createKey.current = null;
                  setReason(e.target.value);
                }}
              />

              <button type="submit" className="primary-button" disabled={creating || !selectedItemId}>
                {creating ? 'Đang tạo…' : 'Tạo phiếu đổi trả'}
              </button>
            </form>
          )}
        </section>
      )}

      <section className="management-section">
        <form
          className="returns-toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(searchInput.trim());
          }}
        >
          <label htmlFor="returns-filter-status">
            Trạng thái
            <select
              id="returns-filter-status"
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value);
              }}
            >
              {statusOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label htmlFor="returns-filter-search">
            Tìm theo mã phiếu / mã đơn / SKU
            <input
              id="returns-filter-search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="RET..., ORD..., SKU..."
            />
          </label>
          <button type="submit" className="returns-secondary-button">
            Lọc danh sách
          </button>
        </form>

        {loading && <p role="status">Đang tải danh sách đổi trả…</p>}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}

        {!loading && data && data.returns.length === 0 && (
          <p className="management-empty">Chưa có phiếu đổi trả nào phù hợp bộ lọc hiện tại.</p>
        )}

        {!loading && data && data.returns.length > 0 && (
          <>
            <div className="management-table-scroll">
              <table className="management-table feedback-table">
                <thead>
                  <tr>
                    <th>Phiếu</th>
                    <th>Đơn hàng & Sản phẩm</th>
                    <th>Số lượng</th>
                    <th>Trạng thái & QC</th>
                    <th>Giá trị giảm</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.returns.map((row) => (
                    <tr key={row.id}>
                      <td data-label="Phiếu">
                        <strong>{row.code}</strong>
                        <small>{row.requestType}</small>
                      </td>
                      <td data-label="Đơn hàng & Sản phẩm">
                        <strong>
                          {row.orderCode} ({row.channel})
                        </strong>
                        <small>
                          {row.sku} — {row.productName}
                        </small>
                      </td>
                      <td data-label="Số lượng">
                        {row.requestedQty}
                        {row.approvedQty !== null ? ` (duyệt ${row.approvedQty})` : ''}
                      </td>
                      <td data-label="Trạng thái & QC">
                        <span
                          className={`returns-badge ${
                            row.status === 'COMPLETED'
                              ? 'ok'
                              : row.status === 'REJECTED'
                                ? 'danger'
                                : 'warn'
                          }`}
                        >
                          {row.status}
                        </span>
                        <small>
                          QC: {row.qcStatus ?? 'Chờ'}
                          {row.approvalType ? ` · ${row.approvalType} (${row.approvalStatus})` : ''}
                        </small>
                      </td>
                      <td data-label="Giá trị giảm">
                        {row.netReturnAmount !== null
                          ? money(Number(row.netReturnAmount) + Number(row.taxReturnAmount ?? 0))
                          : 'Chờ QC'}
                      </td>
                      <td data-label="Thao tác">
                        <Link to={`/management/returns/${row.id}`}>Xử lý phiếu #{row.id}</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {data.total > data.pageSize && (
              <nav className="management-pagination" aria-label="Phân trang đổi trả">
                <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Trang trước
                </button>
                <span>
                  Trang {page} / {Math.ceil(data.total / data.pageSize)}
                </span>
                <button
                  disabled={page * data.pageSize >= data.total}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Trang sau
                </button>
              </nav>
            )}
          </>
        )}
      </section>
    </main>
  );
}
