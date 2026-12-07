import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatDateTime, formatMoney } from '../promotions/promotions.api';
import type { PosDiscountPolicy } from '../orders/pos.api';
import {
  discountExceptionsList,
  discountPolicyGet,
  discountPolicySave,
  type DiscountExceptionListItem,
} from './discount-exceptions.api';
import '../orders/pos.css';

const statusLabels: Record<string, string> = {
  SUBMITTED: 'Chờ Owner duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
};

export default function DiscountExceptionsPage() {
  const session = useOutletContext<AuthSession>();
  const canAccess =
    session.sessionScope === 'FULL' &&
    (session.permissions.includes('UC56') || session.permissions.includes('UC21'));
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const rawPage = params.get('page') ?? '1';
  const page = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;

  const [filterStatus, setFilterStatus] = useState(status);
  const [rows, setRows] = useState<DiscountExceptionListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isOwner, setIsOwner] = useState(false);

  const [policy, setPolicy] = useState<PosDiscountPolicy | null>(null);
  const [maxAmount, setMaxAmount] = useState('');
  const [maxPercent, setMaxPercent] = useState('');
  const [policyReason, setPolicyReason] = useState('');
  const [policyBusy, setPolicyBusy] = useState(false);
  const [policyNotice, setPolicyNotice] = useState('');
  const [policyError, setPolicyError] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const policyOp = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    if (!canAccess) {
      setLoading(false);
      setError('Tài khoản không có quyền xem yêu cầu duyệt giảm giá.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setFilterStatus(status);
    Promise.all([discountExceptionsList(status, page), discountPolicyGet()])
      .then(([listRes, pol]) => {
        if (!active) return;
        setRows(listRes.requests);
        setTotal(listRes.total);
        setIsOwner(listRes.isOwner);
        setPolicy(pol);
        setMaxAmount(pol.maxAmount ?? '');
        setMaxPercent(pol.maxPercent ?? '');
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Không tải được danh sách ngoại lệ.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canAccess, status, page, reloadTick]);

  async function savePolicy(e: FormEvent) {
    e.preventDefault();
    if (!policy || !isOwner || policyBusy) return;
    setPolicyBusy(true);
    setPolicyError('');
    setPolicyNotice('');
    try {
      const input = {
        maxAmount: maxAmount.trim() ? maxAmount.trim() : null,
        maxPercent: maxPercent.trim() ? maxPercent.trim() : null,
        expectedMaxAmount: policy.maxAmount,
        expectedMaxPercent: policy.maxPercent,
        reason: policyReason.trim(),
      };
      const fp = JSON.stringify(input);
      if (policyOp.current?.fingerprint !== fp) {
        policyOp.current = { fingerprint: fp, key: crypto.randomUUID() };
      }
      const saved = await discountPolicySave(input, session.csrfToken, policyOp.current.key);
      setPolicy(saved);
      setMaxAmount(saved.maxAmount ?? '');
      setMaxPercent(saved.maxPercent ?? '');
      setPolicyReason('');
      setPolicyNotice('Đã cập nhật ngưỡng giảm giá POS.');
    } catch (cause) {
      setPolicyError(cause instanceof Error ? cause.message : 'Không thể lưu ngưỡng giảm giá.');
    } finally {
      setPolicyBusy(false);
    }
  }

  return (
    <main className="management-main pos-page">
      <h1>Duyệt giảm giá vượt mức (UC56)</h1>
      <p>
        Owner xem xét và quyết định ngoại lệ giảm giá trước khi thu tiền tại quầy. Không tự duyệt và chỉ áp dụng một lần theo phiên bản báo giá đã duyệt.
      </p>

      {canAccess && (
        <div className="pos-actions">
          <button
            type="button"
            className="pos-secondary-button"
            disabled={loading}
            onClick={() => setReloadTick((v) => v + 1)}
          >
            Tải lại danh sách
          </button>
        </div>
      )}

      {loading && <p role="status">Đang tải danh sách ngoại lệ giảm giá…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {canAccess && !loading && isOwner && policy && (
        <section className="management-section">
          <h2>Ngưỡng giảm giá nhân viên tại quầy</h2>
          <p className="pos-note">
            Mức giảm vượt quá hạn mức số tiền hoặc phần trăm cấu hình ở đây phải trình Owner duyệt (UC56).
          </p>
          {policyError && (
            <p role="alert" className="form-error">
              {policyError}
            </p>
          )}
          {policyNotice && (
            <p role="status" className="form-success">
              {policyNotice}
            </p>
          )}
          <form className="management-form" onSubmit={(e) => void savePolicy(e)}>
            <label htmlFor="policy-max-amount">Hạn mức tiền giảm tối đa (đ, để trống nếu không đặt)</label>
            <input
              id="policy-max-amount"
              disabled={policyBusy}
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              placeholder="VD: 300000"
            />
            <label htmlFor="policy-max-percent">Hạn mức phần trăm tối đa (%, để trống nếu không đặt)</label>
            <input
              id="policy-max-percent"
              disabled={policyBusy}
              value={maxPercent}
              onChange={(e) => setMaxPercent(e.target.value)}
              placeholder="VD: 10"
            />
            <label htmlFor="policy-reason">Lý do cấu hình</label>
            <textarea
              id="policy-reason"
              required
              minLength={5}
              maxLength={1000}
              disabled={policyBusy}
              value={policyReason}
              onChange={(e) => setPolicyReason(e.target.value)}
            />
            <button type="submit" className="primary-button" disabled={policyBusy}>
              {policyBusy ? 'Đang lưu…' : 'Lưu ngưỡng giảm giá'}
            </button>
          </form>
        </section>
      )}

      {canAccess && !loading && !error && (
        <section className="management-section">
          <form
            className="reconciliation-filters"
            onSubmit={(e) => {
              e.preventDefault();
              setParams({ status: filterStatus });
            }}
          >
            <label htmlFor="exc-filter-status">
              Trạng thái
              <select
                id="exc-filter-status"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="">Tất cả</option>
                <option value="SUBMITTED">Chờ Owner duyệt</option>
                <option value="APPROVED">Đã duyệt</option>
                <option value="REJECTED">Từ chối</option>
              </select>
            </label>
            <button type="submit" className="pos-secondary-button">
              Lọc yêu cầu
            </button>
          </form>

          {rows.length === 0 ? (
            <p className="pos-note">Không có yêu cầu duyệt giảm giá nào.</p>
          ) : (
            <div className="management-table-scroll" style={{ marginTop: 16 }}>
              <table className="management-table feedback-table pos-list-table">
                <thead>
                  <tr>
                    <th>Mã yêu cầu</th>
                    <th>Đơn nháp</th>
                    <th>Giảm đề xuất</th>
                    <th>Người trình</th>
                    <th>Trạng thái</th>
                    <th>Chi tiết</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td data-label="Mã yêu cầu">
                        <strong>#{r.id}</strong>
                        <small>{formatDateTime(r.createdAt)}</small>
                      </td>
                      <td data-label="Đơn nháp">
                        Nháp #{r.draftId} (v{r.requestedVersion})
                        <small>Hiện tại: {r.draftStatus} v{r.draftVersion}</small>
                      </td>
                      <td data-label="Giảm đề xuất">
                        {r.requestedAmount ? formatMoney(r.requestedAmount) : '0 đ'}
                        <small>{r.promotionCode ? `Mã ${r.promotionCode}` : 'Giảm trực tiếp'}</small>
                      </td>
                      <td data-label="Người trình">{r.requester}</td>
                      <td data-label="Trạng thái">
                        {statusLabels[r.status] ?? r.status}
                        {r.expired && <small>Đã quá hạn</small>}
                      </td>
                      <td data-label="Chi tiết">
                        <Link to={`/management/discount-exceptions/${r.id}`}>Xem #{r.id}</Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <nav className="management-pagination" aria-label="Phân trang duyệt giảm giá">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setParams({ status, page: String(page - 1) })}
            >
              Trang trước
            </button>
            <span>
              Trang {page} · {total} yêu cầu
            </span>
            <button
              type="button"
              disabled={page * 20 >= total}
              onClick={() => setParams({ status, page: String(page + 1) })}
            >
              Trang sau
            </button>
          </nav>
        </section>
      )}
    </main>
  );
}
