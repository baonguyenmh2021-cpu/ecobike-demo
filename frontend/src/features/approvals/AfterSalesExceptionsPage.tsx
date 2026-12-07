import { useEffect, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatMoney } from '../promotions/promotions.api';
import {
  formatWarrantyDateTime,
  responsibilityLabels,
} from '../warranties/warranties.api';
import {
  listAfterSalesExceptions,
  type AfterSalesExceptionListResponse,
} from './after-sales-exceptions.api';
import '../warranties/warranties.css';

const typeLabels: Record<string, string> = {
  RETURN_EXCEPTION: 'Ngoại lệ đổi trả',
  WARRANTY_EXCEPTION: 'Ngoại lệ bảo hành',
};

const statusLabels: Record<string, string> = {
  SUBMITTED: 'Chờ Owner duyệt',
  APPROVED: 'Đã duyệt ngoại lệ',
  REJECTED: 'Đã từ chối',
};

export default function AfterSalesExceptionsPage() {
  const session = useOutletContext<AuthSession>();
  const canAccess =
    session.sessionScope === 'FULL' && session.permissions.includes('UC57');

  const [params, setParams] = useSearchParams();
  const type = params.get('type') ?? '';
  const status = params.get('status') ?? '';
  const rawPage = params.get('page') ?? '1';
  const page = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;

  const [filterType, setFilterType] = useState(type);
  const [filterStatus, setFilterStatus] = useState(status);
  const [data, setData] = useState<AfterSalesExceptionListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!canAccess) {
      setLoading(false);
      setError('Chỉ Owner có quyền UC57 mới được truy cập danh sách ngoại lệ hậu mãi.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setFilterType(type);
    setFilterStatus(status);
    listAfterSalesExceptions(page, type, status)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được danh sách ngoại lệ UC57.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canAccess, page, type, status]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: Record<string, string> = { page: '1' };
    if (filterType) next.type = filterType;
    if (filterStatus) next.status = filterStatus;
    setParams(next);
  }

  return (
    <main className="management-main">
      <div className="management-title-row">
        <div>
          <p className="eyebrow">Owner · UC57</p>
          <h1>Duyệt ngoại lệ đổi trả &amp; bảo hành</h1>
          <p className="warranty-note">
            Owner quyết định ngoại lệ chi phí hoặc thời hạn chính sách; kết luận kiểm tra hàng hóa và kỹ thuật ban đầu được bảo toàn nguyên vẹn.
          </p>
        </div>
      </div>

      <section className="warranty-card" style={{ marginBottom: 18 }}>
        <form className="warranty-toolbar" onSubmit={applyFilters}>
          <label>
            Loại ngoại lệ
            <select value={filterType} onChange={(e) => setFilterType(e.target.value)}>
              <option value="">Tất cả loại ngoại lệ</option>
              <option value="WARRANTY_EXCEPTION">Ngoại lệ bảo hành</option>
              <option value="RETURN_EXCEPTION">Ngoại lệ đổi trả</option>
            </select>
          </label>
          <label>
            Trạng thái duyệt
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value="">Tất cả trạng thái</option>
              <option value="SUBMITTED">Chờ Owner duyệt</option>
              <option value="APPROVED">Đã duyệt</option>
              <option value="REJECTED">Đã từ chối</option>
            </select>
          </label>
          <button className="primary-button" type="submit">Lọc hồ sơ</button>
        </form>
      </section>

      {error && <p className="form-error" role="alert">{error}</p>}
      {loading && <p role="status">Đang tải danh sách ngoại lệ hậu mãi…</p>}

      {!loading && data && (
        <section className="warranty-card">
          <h2>Hồ sơ ngoại lệ ({data.total})</h2>
          {data.items.length === 0 ? (
            <p className="warranty-note">Chưa có hồ sơ ngoại lệ hậu mãi nào khớp bộ lọc.</p>
          ) : (
            <div className="warranty-table-wrap">
              <table className="management-table">
                <thead>
                  <tr>
                    <th>Mã hồ sơ</th>
                    <th>Loại &amp; đối tượng</th>
                    <th>Sản phẩm / Số khung</th>
                    <th>Giá trị dự kiến</th>
                    <th>Trách nhiệm chi phí</th>
                    <th>Trạng thái</th>
                    <th>Ngày tạo</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td><strong>#{item.id}</strong></td>
                      <td>
                        <div>{typeLabels[item.approvalType] ?? item.approvalType}</div>
                        <small>{item.refCode}{item.orderCode ? ` · ${item.orderCode}` : ''}</small>
                      </td>
                      <td>
                        <div>{item.productName || item.sku || '—'}</div>
                        {item.frameNumber && <small>Khung: {item.frameNumber}</small>}
                      </td>
                      <td>{item.requestedAmount ? formatMoney(item.requestedAmount) : '—'}</td>
                      <td>{responsibilityLabels[item.costResponsibility] ?? item.costResponsibility}</td>
                      <td>
                        <span className={`warranty-badge ${item.status === 'REJECTED' || item.expired ? 'warn' : ''}`}>
                          {statusLabels[item.status] ?? item.status}
                          {item.status === 'SUBMITTED' && item.expired ? ' (Hết hạn)' : ''}
                        </span>
                      </td>
                      <td>{formatWarrantyDateTime(item.createdAt)}</td>
                      <td>
                        <Link className="warranty-secondary-button" to={`/management/after-sales-exceptions/${item.id}`}>
                          Xem &amp; quyết định
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="management-pagination">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => {
                const next: Record<string, string> = { page: String(page - 1) };
                if (type) next.type = type;
                if (status) next.status = status;
                setParams(next);
              }}
            >
              Trang trước
            </button>
            <span>Trang {page}</span>
            <button
              type="button"
              disabled={page * data.pageSize >= data.total}
              onClick={() => {
                const next: Record<string, string> = { page: String(page + 1) };
                if (type) next.type = type;
                if (status) next.status = status;
                setParams(next);
              }}
            >
              Trang sau
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
