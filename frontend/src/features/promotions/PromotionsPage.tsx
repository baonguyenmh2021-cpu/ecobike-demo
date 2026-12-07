import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import {
  channelLabels,
  formatDateTime,
  formatMoney,
  promotionList,
  promotionStatuses,
  scopeLabels,
  type Promotion,
} from './promotions.api';
import PromotionForm from './PromotionForm';
import './promotions.css';

export default function PromotionsPage({ create = false }: { create?: boolean }) {
  const session = useOutletContext<AuthSession>();
  const canManage = session.sessionScope === 'FULL' && session.permissions.includes('UC48');
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();

  const q = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const channel = params.get('channel') ?? '';
  const rawPage = params.get('page') ?? '1';
  const page = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;

  const [search, setSearch] = useState(q);
  const [statusFilter, setStatusFilter] = useState(status);
  const [channelFilter, setChannelFilter] = useState(channel);
  const [rows, setRows] = useState<Promotion[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(create);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    setCreating(create);
  }, [create]);

  useEffect(() => {
    if (!canManage) {
      setLoading(false);
      setError('Tài khoản không có quyền quản lý chính sách khuyến mãi.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setSearch(q);
    setStatusFilter(status);
    setChannelFilter(channel);
    promotionList(q, status, channel, page)
      .then((res) => {
        if (!active) return;
        setRows(res.promotions);
        setTotal(res.total);
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được danh sách khuyến mãi.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canManage, q, status, channel, page, reloadTick]);

  function submitFilters(e: FormEvent) {
    e.preventDefault();
    setParams({ q: search.trim(), status: statusFilter, channel: channelFilter });
  }

  return (
    <main className="management-main promotions-page">
      <h1>Chính sách khuyến mãi</h1>
      <p>
        Quản lý mã ưu đãi, phạm vi sản phẩm, kênh bán và thời hạn. Mỗi đơn áp dụng tối đa một mã, không cộng dồn và không ảnh hưởng đơn hàng đã chốt giá.
      </p>

      {canManage && (
        <div className="promotions-actions">
          <button type="button" onClick={() => setCreating((v) => !v)}>
            {creating ? 'Đóng tạo mới' : 'Tạo chương trình mới'}
          </button>
          <button type="button" disabled={loading} onClick={() => setReloadTick((v) => v + 1)}>
            Tải lại danh sách
          </button>
        </div>
      )}

      {creating && canManage && (
        <section className="management-section">
          <h2>Chương trình khuyến mãi mới</h2>
          <PromotionForm onSaved={(saved) => navigate(`/management/promotions/${saved.id}`)} />
        </section>
      )}

      <section className="management-section">
        <form className="reconciliation-filters promotions-filters" onSubmit={submitFilters}>
          <label htmlFor="promo-filter-q">
            Tìm theo mã
            <input
              id="promo-filter-q"
              maxLength={80}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label htmlFor="promo-filter-status">
            Trạng thái
            <select
              id="promo-filter-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">Tất cả</option>
              <option value="DRAFT">Bản nháp</option>
              <option value="ACTIVE">Đang áp dụng</option>
              <option value="INACTIVE">Ngừng áp dụng</option>
            </select>
          </label>
          <label htmlFor="promo-filter-channel">
            Kênh
            <select
              id="promo-filter-channel"
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
            >
              <option value="">Tất cả kênh</option>
              <option value="ALL">Dùng chung (ALL)</option>
              <option value="ONLINE">Đơn online</option>
              <option value="POS">Tại quầy (POS)</option>
            </select>
          </label>
          <button type="submit">Lọc khuyến mãi</button>
        </form>

        {loading && <p role="status">Đang tải danh sách khuyến mãi…</p>}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {!loading && !error && rows.length === 0 && <p>Không có chương trình khuyến mãi phù hợp.</p>}

        {!loading && !error && rows.length > 0 && (
          <div className="management-table-scroll">
            <table className="management-table feedback-table">
              <thead>
                <tr>
                  <th>Mã</th>
                  <th>Mức giảm</th>
                  <th>Kênh / Phạm vi</th>
                  <th>Thời hạn</th>
                  <th>Trạng thái / Lượt</th>
                  <th>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Mã">
                      <strong>{r.code}</strong>
                      <small>{r.isPublic ? 'Công khai UC04' : 'Nội bộ'}</small>
                    </td>
                    <td data-label="Mức giảm">
                      {r.discountType === 'PERCENTAGE'
                        ? `Giảm ${Number(r.discountValue)}%`
                        : `Giảm ${formatMoney(r.discountValue)}`}
                      <small>
                        {r.maxDiscount !== null ? `Tối đa ${formatMoney(r.maxDiscount)}` : 'Không trần'}
                      </small>
                    </td>
                    <td data-label="Kênh / Phạm vi">
                      {channelLabels[r.channelScope] ?? r.channelScope}
                      <small>{scopeLabels[r.scopeType] ?? r.scopeType}</small>
                    </td>
                    <td data-label="Thời hạn">
                      {formatDateTime(r.startDate)}
                      <small>đến {formatDateTime(r.endDate)}</small>
                    </td>
                    <td data-label="Trạng thái / Lượt">
                      {promotionStatuses[r.status] ?? r.status}
                      <small>
                        Đã dùng {r.usedCount}
                        {r.maxUses !== null ? ` / ${r.maxUses}` : ' (không giới hạn)'}
                      </small>
                    </td>
                    <td data-label="Chi tiết">
                      <Link to={`/management/promotions/${r.id}`}>Xem {r.code}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !error && (
          <nav className="management-pagination" aria-label="Phân trang khuyến mãi">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setParams({ q, status, channel, page: String(page - 1) })}
            >
              Trang trước
            </button>
            <span>
              Trang {page} · {total} chương trình
            </span>
            <button
              type="button"
              disabled={page * 20 >= total}
              onClick={() => setParams({ q, status, channel, page: String(page + 1) })}
            >
              Trang sau
            </button>
          </nav>
        )}
      </section>
    </main>
  );
}
