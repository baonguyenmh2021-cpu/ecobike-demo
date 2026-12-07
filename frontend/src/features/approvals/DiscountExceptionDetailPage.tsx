import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatDateTime, formatMoney } from '../promotions/promotions.api';
import {
  decideDiscountException,
  discountExceptionDetail,
  type DiscountExceptionDetail,
} from './discount-exceptions.api';
import '../orders/pos.css';

export default function DiscountExceptionDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();
  const canAccess =
    session.sessionScope === 'FULL' &&
    (session.permissions.includes('UC56') || session.permissions.includes('UC21'));

  const [detail, setDetail] = useState<DiscountExceptionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [validHours, setValidHours] = useState(24);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [decideError, setDecideError] = useState('');

  const op = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    if (!canAccess) {
      setLoading(false);
      setError('Tài khoản không có quyền xem chi tiết ngoại lệ giảm giá.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setDecideError('');
    setDetail(null);
    discountExceptionDetail(id)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Không tải được yêu cầu duyệt.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canAccess, id, reloadTick]);

  async function submitDecision(e: FormEvent) {
    e.preventDefault();
    if (!detail || !confirmed || busy) return;
    setBusy(true);
    setDecideError('');
    setNotice('');
    try {
      const input = {
        decision,
        expectedRevision: detail.revision,
        reason: reason.trim(),
        validHours,
      };
      const fp = JSON.stringify({ id: detail.id, ...input });
      if (op.current?.fingerprint !== fp) {
        op.current = { fingerprint: fp, key: crypto.randomUUID() };
      }
      const res = await decideDiscountException(detail.id, input, session.csrfToken, op.current.key);
      setReason('');
      setConfirmed(false);
      setNotice(
        res.status === 'APPROVED'
          ? `Đã duyệt ngoại lệ giảm giá #${res.id}. Nhân viên tại quầy có thể thu tiền trước khi hết hạn.`
          : `Đã từ chối ngoại lệ giảm giá #${res.id}.`,
      );
      setReloadTick((v) => v + 1);
    } catch (cause) {
      setDecideError(cause instanceof Error ? cause.message : 'Không thể ghi quyết định duyệt.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="management-main pos-page">
      <Link to="/management/discount-exceptions">Danh sách duyệt giảm giá</Link>
      <h1>{detail ? `Ngoại lệ giảm giá #${detail.id}` : 'Chi tiết duyệt giảm giá'}</h1>

      <div className="pos-actions">
        <button
          type="button"
          className="pos-secondary-button"
          disabled={loading || busy}
          onClick={() => {
            setNotice('');
            setReloadTick((v) => v + 1);
          }}
        >
          Tải lại trạng thái
        </button>
      </div>

      {loading && <p role="status">Đang tải thông tin yêu cầu duyệt…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="form-success">
          {notice}
        </p>
      )}

      {detail && (
        <>
          <section className="management-section">
            <h2>Thông tin đề xuất</h2>
            <p className="pos-note">
              Trạng thái: <strong>{detail.status}</strong> · Người trình: <strong>{detail.requester}</strong> ·
              Đơn nháp #{detail.draft.id} ({detail.draft.status} · v{detail.draft.version})
            </p>

            {detail.quoteChanged && (
              <p className="pos-warning" role="alert">
                Báo giá hoặc phiên bản đơn nháp đã thay đổi kể từ lúc trình duyệt. Không thể duyệt bản cũ; cần trình lại yêu cầu mới.
              </p>
            )}
            {detail.draft.orderId && (
              <p className="pos-warning" role="alert">
                Đơn nháp đã được chốt thành đơn hàng #{detail.draft.orderId}; không thể áp ngoại lệ lên đơn đã thanh toán.
              </p>
            )}
            {detail.selfRequested && (
              <p className="pos-warning" role="status">
                Bạn là người đề xuất yêu cầu này nên không được phép tự duyệt.
              </p>
            )}

            <dl className="pos-summary-list" style={{ maxWidth: 640, marginTop: 14 }}>
              <div className="pos-summary-row">
                <dt>Tạm tính tại lúc trình</dt>
                <dd>{detail.snapshot?.subtotal ? formatMoney(detail.snapshot.subtotal) : formatMoney(detail.draft.subtotal)}</dd>
              </div>
              <div className="pos-summary-row">
                <dt>Tổng giảm đề xuất</dt>
                <dd>
                  {detail.requestedAmount ? formatMoney(detail.requestedAmount) : '0 đ'}
                  {detail.snapshot?.promotionCode ? ` (gồm mã ${detail.snapshot.promotionCode})` : ''}
                </dd>
              </div>
              <div className="pos-summary-row">
                <dt>Tổng thu sau giảm</dt>
                <dd>{detail.snapshot?.total ? formatMoney(detail.snapshot.total) : formatMoney(detail.draft.total)}</dd>
              </div>
              <div className="pos-summary-row">
                <dt>Hạn hiệu lực</dt>
                <dd>{detail.expiresAt ? formatDateTime(detail.expiresAt) : 'Không có'}</dd>
              </div>
              <div className="pos-summary-row">
                <dt>Lý do nhân viên trình</dt>
                <dd>{detail.snapshot?.reason ?? 'Không có'}</dd>
              </div>
              {detail.approver && (
                <div className="pos-summary-row">
                  <dt>Owner quyết định</dt>
                  <dd>
                    {detail.approver} ({detail.decidedAt ? formatDateTime(detail.decidedAt) : ''}) — {detail.reason}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {detail.canDecide && !detail.quoteChanged && !detail.draft.orderId && (
            <section className="management-section">
              <h2>Quyết định của Owner (UC56)</h2>
              <form className="management-form" onSubmit={(e) => void submitDecision(e)}>
                {decideError && (
                  <p role="alert" className="form-error">
                    {decideError}
                  </p>
                )}
                <label htmlFor="uc56-decision">Quyết định</label>
                <select
                  id="uc56-decision"
                  disabled={busy}
                  value={decision}
                  onChange={(e) => setDecision(e.target.value as 'APPROVED' | 'REJECTED')}
                >
                  <option value="APPROVED">Duyệt ngoại lệ (dùng 1 lần trước thu tiền)</option>
                  <option value="REJECTED">Từ chối ngoại lệ</option>
                </select>

                {decision === 'APPROVED' && (
                  <>
                    <label htmlFor="uc56-valid-hours">Hiệu lực quyết định (giờ)</label>
                    <input
                      id="uc56-valid-hours"
                      type="number"
                      min={1}
                      max={72}
                      required
                      disabled={busy}
                      value={validHours}
                      onChange={(e) => setValidHours(Math.max(1, Math.min(72, Number(e.target.value) || 24)))}
                    />
                  </>
                )}

                <label htmlFor="uc56-reason">Lý do quyết định</label>
                <textarea
                  id="uc56-reason"
                  required
                  minLength={5}
                  maxLength={1000}
                  disabled={busy}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setNotice('');
                  }}
                />

                <label className="pos-checkbox" htmlFor="uc56-confirm">
                  <input
                    id="uc56-confirm"
                    type="checkbox"
                    required
                    disabled={busy}
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  Tôi xác nhận đã kiểm tra báo giá, biên lợi nhuận và quyết định độc lập.
                </label>

                <button
                  type="submit"
                  className={decision === 'APPROVED' ? 'primary-button' : 'pos-danger-button'}
                  disabled={busy}
                >
                  {busy ? 'Đang xử lý…' : decision === 'APPROVED' ? 'Duyệt ngoại lệ' : 'Từ chối ngoại lệ'}
                </button>
              </form>
            </section>
          )}
        </>
      )}
    </main>
  );
}
