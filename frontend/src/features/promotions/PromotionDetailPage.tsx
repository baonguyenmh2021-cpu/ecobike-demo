import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import {
  channelLabels,
  formatDateTime,
  formatMoney,
  promotionDetail,
  promotionStatuses,
  scopeLabels,
  transitionPromotion,
  type Promotion,
} from './promotions.api';
import PromotionForm from './PromotionForm';
import './promotions.css';

export default function PromotionDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();
  const canManage = session.sessionScope === 'FULL' && session.permissions.includes('UC48');

  const [promotion, setPromotion] = useState<Promotion | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [transitionError, setTransitionError] = useState('');

  const running = useRef(false);
  const operation = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    if (!canManage) {
      setLoading(false);
      setError('Tài khoản không có quyền quản lý chính sách khuyến mãi.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setTransitionError('');
    setPromotion(null);
    setEditing(false);
    promotionDetail(id)
      .then((res) => {
        if (active) setPromotion(res);
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được chương trình khuyến mãi.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canManage, id, reloadTick]);

  async function submitTransition(e: FormEvent, action: 'activate' | 'disable') {
    e.preventDefault();
    if (!promotion || !confirmed || running.current) return;
    setTransitionError('');
    setNotice('');
    const payload = { expectedRevision: promotion.revision, reason: reason.trim() };
    const fingerprint = JSON.stringify({ id: promotion.id, action, ...payload });
    if (operation.current?.fingerprint !== fingerprint) {
      operation.current = { fingerprint, key: crypto.randomUUID() };
    }
    running.current = true;
    setBusy(true);
    try {
      const updated = await transitionPromotion(
        promotion.id,
        action,
        payload,
        session.csrfToken,
        operation.current.key,
      );
      setPromotion(updated);
      setReason('');
      setConfirmed(false);
      setNotice(
        action === 'activate'
          ? 'Đã kích hoạt chương trình khuyến mãi. Đơn hàng đã chốt trước đó giữ nguyên giá.'
          : 'Đã ngừng áp dụng chương trình khuyến mãi. Đơn hàng đã chốt không bị thay đổi.',
      );
    } catch (cause) {
      setTransitionError(
        cause instanceof Error ? cause.message : 'Không thể chuyển trạng thái chương trình.',
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const nextAction: 'activate' | 'disable' | null =
    promotion?.status === 'ACTIVE' ? 'disable' : promotion ? 'activate' : null;

  return (
    <main className="management-main promotions-page">
      <Link to="/management/promotions">Danh sách khuyến mãi</Link>
      <h1>{promotion ? `Khuyến mãi · ${promotion.code}` : 'Chi tiết khuyến mãi'}</h1>

      <div className="promotions-actions">
        <button
          type="button"
          disabled={loading || busy}
          onClick={() => {
            setNotice('');
            setReloadTick((v) => v + 1);
          }}
        >
          Tải lại chương trình
        </button>
      </div>

      {loading && <p role="status">Đang tải chương trình khuyến mãi…</p>}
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

      {promotion && (
        <>
          <section className="management-section">
            <h2>Thông tin chính sách</h2>
            <p className="promotions-note">
              Phiên bản #{promotion.version} · Trạng thái:{' '}
              <strong>{promotionStatuses[promotion.status] ?? promotion.status}</strong> · Không cộng dồn (tối đa 1 mã/đơn). Thay đổi hoặc ngừng áp dụng không sửa các đơn đã chốt giá.
            </p>
            <dl className="promotions-summary">
              <div>
                <dt>Mức giảm</dt>
                <dd>
                  {promotion.discountType === 'PERCENTAGE'
                    ? `${Number(promotion.discountValue)}%`
                    : formatMoney(promotion.discountValue)}
                </dd>
              </div>
              <div>
                <dt>Mức giảm tối đa</dt>
                <dd>{formatMoney(promotion.maxDiscount)}</dd>
              </div>
              <div>
                <dt>Đơn tối thiểu</dt>
                <dd>{promotion.minOrder !== null ? formatMoney(promotion.minOrder) : '0 đ'}</dd>
              </div>
              <div>
                <dt>Kênh áp dụng</dt>
                <dd>{channelLabels[promotion.channelScope] ?? promotion.channelScope}</dd>
              </div>
              <div>
                <dt>Thời gian bắt đầu</dt>
                <dd>{formatDateTime(promotion.startDate)}</dd>
              </div>
              <div>
                <dt>Thời gian kết thúc</dt>
                <dd>{formatDateTime(promotion.endDate)}</dd>
              </div>
              <div>
                <dt>Lượt đã sử dụng / Tối đa</dt>
                <dd>
                  {promotion.usedCount} / {promotion.maxUses ?? 'Không giới hạn'}
                </dd>
              </div>
              <div>
                <dt>Phạm vi & Công khai</dt>
                <dd>
                  {scopeLabels[promotion.scopeType] ?? promotion.scopeType} ·{' '}
                  {promotion.isPublic ? 'Hiển thị công khai UC04' : 'Chỉ dùng nội bộ'}
                </dd>
              </div>
            </dl>

            {promotion.scopeType === 'SKU' && (
              <div>
                <h3>Sản phẩm áp dụng ({promotion.products.length})</h3>
                <ul>
                  {promotion.products.map((p) => (
                    <li key={p.id}>
                      <strong>{p.sku}</strong> — {p.name} ({p.status})
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="promotions-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditing((v) => !v);
                  setNotice('');
                }}
              >
                {editing ? 'Đóng chỉnh sửa' : 'Chỉnh sửa điều kiện'}
              </button>
            </div>

            {editing && (
              <PromotionForm
                key={promotion.revision}
                promotion={promotion}
                onSaved={(saved) => {
                  setPromotion(saved);
                  setEditing(false);
                  setNotice('Đã lưu thay đổi khuyến mãi. Các đơn hàng đã chốt giữ nguyên snapshot.');
                }}
              />
            )}
          </section>

          {nextAction && (
            <section className="management-section">
              <h2>
                {nextAction === 'activate' ? 'Kích hoạt chương trình' : 'Ngừng áp dụng chương trình'}
              </h2>
              <form
                className="management-form"
                onSubmit={(e) => {
                  void submitTransition(e, nextAction);
                }}
              >
                {transitionError && (
                  <p role="alert" className="form-error">
                    {transitionError}
                  </p>
                )}
                <label htmlFor="promo-transition-reason">
                  {nextAction === 'activate' ? 'Lý do kích hoạt' : 'Lý do ngừng áp dụng'}
                </label>
                <textarea
                  id="promo-transition-reason"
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
                <label className="promotions-checkbox-row" htmlFor="promo-transition-confirm">
                  <input
                    id="promo-transition-confirm"
                    type="checkbox"
                    required
                    disabled={busy}
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  {nextAction === 'activate'
                    ? 'Tôi xác nhận các điều kiện khuyến mãi đã hợp lệ để kích hoạt.'
                    : 'Tôi xác nhận ngừng áp dụng mã này cho đơn hàng mới (đơn cũ giữ nguyên).'}
                </label>
                <button
                  type="submit"
                  className={nextAction === 'activate' ? 'primary-button' : 'promotions-danger-button'}
                  disabled={busy}
                >
                  {busy
                    ? 'Đang xử lý…'
                    : nextAction === 'activate'
                      ? 'Kích hoạt chương trình'
                      : 'Ngừng áp dụng'}
                </button>
              </form>
            </section>
          )}
        </>
      )}
    </main>
  );
}
