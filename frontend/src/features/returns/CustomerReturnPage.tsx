import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { getSession, type AuthSession } from '../auth/auth.api';
import { useOptionalSession } from '../auth/session-context';
import { money } from '../products/products.api';
import StoreHeader from '../products/StoreHeader';
import {
  checkReturnEligibility,
  createPublicReturn,
  type ReturnEligibility,
} from './returns.api';
import '../orders/tracking.css';
import './returns.css';

const returnStatusLabels: Record<string, string> = {
  REQUESTED: 'Đã gửi yêu cầu (chờ duyệt/tiếp nhận)',
  RECEIVED_PENDING_APPROVAL: 'Đã nhận hàng cách ly, chờ duyệt',
  APPROVED: 'Đã duyệt (chờ tiếp nhận/QC)',
  COMPLETED: 'Hoàn tất đổi trả',
  REJECTED: 'Từ chối',
  CANCELED: 'Đã hủy',
};

export default function CustomerReturnPage() {
  const [params] = useSearchParams();
  const [orderCode, setOrderCode] = useState(params.get('code') ?? '');
  const sessionCtx = useOptionalSession();
  const [fallbackSession, setFallbackSession] = useState<AuthSession | null>(null);
  const session = sessionCtx ? sessionCtx.session : fallbackSession;
  const [eligibility, setEligibility] = useState<ReturnEligibility | null>(null);
  const [selectedItemId, setSelectedItemId] = useState('');
  const [requestType, setRequestType] = useState<'RETURN' | 'EXCHANGE'>('RETURN');
  const [quantity, setQuantity] = useState(1);
  const [frameNumber, setFrameNumber] = useState('');
  const [reason, setReason] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createdCode, setCreatedCode] = useState('');
  const [createdId, setCreatedId] = useState('');
  const idempotencyKey = useRef<string | null>(null);

  useEffect(() => {
    if (sessionCtx) return;
    let active = true;
    getSession()
      .then((s) => {
        if (active) setFallbackSession(s);
      })
      .catch(() => {
        if (active) setFallbackSession(null);
      });
    return () => {
      active = false;
    };
  }, [sessionCtx]);

  async function loadEligibility(codeToFetch: string, preserveNotice = false) {
    const clean = codeToFetch.trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    if (!preserveNotice) setNotice('');
    try {
      const data = await checkReturnEligibility(clean);
      setEligibility(data);
      const firstAvailable = data.items.find((i) => i.remainingQty > 0);
      setSelectedItemId(firstAvailable?.orderItemId ?? '');
      setQuantity(1);
      setFrameNumber(firstAvailable?.frameNumber ?? '');
      idempotencyKey.current = null;
    } catch (cause) {
      setEligibility(null);
      if (cause instanceof ApiRequestError && cause.status === 403) {
        setError(
          'Chưa xác minh quyền sở hữu đơn. Hãy đăng nhập đúng tài khoản mua hàng hoặc xác minh email đơn mua nhanh tại trang Tra cứu đơn hàng trước.',
        );
      } else {
        setError(cause instanceof Error ? cause.message : 'Không thể kiểm tra điều kiện đổi trả.');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const initial = params.get('code');
    if (initial) {
      void loadEligibility(initial);
    }
  }, [params]);

  function handleLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatedCode('');
    setCreatedId('');
    void loadEligibility(orderCode);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!eligibility || !selectedItemId) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      idempotencyKey.current ??= crypto.randomUUID();
      const proofToken = session?.csrfToken ?? eligibility.returnToken ?? '';
      const selectedItem = eligibility.items.find((i) => i.orderItemId === selectedItemId);
      const result = await createPublicReturn(
        {
          orderCode: eligibility.orderCode,
          orderItemId: selectedItemId,
          quantity,
          requestType,
          reason: reason.trim(),
          ...(selectedItem?.productKind === 'VEHICLE' && frameNumber.trim()
            ? { frameNumber: frameNumber.trim() }
            : {}),
          ...(evidenceUrl.trim() ? { evidenceUrl: evidenceUrl.trim() } : {}),
          verified: true,
        },
        proofToken,
        idempotencyKey.current,
      );
      setCreatedCode(result.code);
      setCreatedId(result.id);
      setNotice(
        `Đã tạo yêu cầu đổi trả ${result.code} ở trạng thái chờ xử lý (${returnStatusLabels[result.status] ?? result.status}). Chưa hoàn tiền hoặc nhập lại tồn bán.`,
      );
      setReason('');
      setEvidenceUrl('');
      idempotencyKey.current = null;
      await loadEligibility(eligibility.orderCode, true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể gửi yêu cầu đổi trả.');
    } finally {
      setSubmitting(false);
    }
  }

  const chosenItem = eligibility?.items.find((i) => i.orderItemId === selectedItemId) ?? null;

  return (
    <div className="store-page">
      <StoreHeader />
      <main className="store-main tracking-main">
        <Link className="back-link" to="/track-order">
          ← Tra cứu đơn hàng
        </Link>
        <p className="eyebrow">Hậu mãi / Đổi trả (UC15)</p>
        <h1>Yêu cầu đổi trả sản phẩm</h1>
        <p>
          Chỉ áp dụng cho đơn đã bàn giao/hoàn tất. Yêu cầu mới chưa làm thay đổi tồn kho hoặc phát sinh hoàn tiền ngay.
        </p>

        {error && (
          <p role="alert" className="form-error">
            {error}{' '}
            {!session && (
              <Link to={`/track-order?code=${encodeURIComponent(orderCode.trim())}`}>
                Xác minh đơn hàng
              </Link>
            )}
          </p>
        )}
        {notice && (
          <p role="status" className="form-success">
            {notice}
          </p>
        )}

        <form className="tracking-form" onSubmit={handleLookup}>
          <label htmlFor="returnOrderCode">Mã đơn hàng cần đổi trả</label>
          <input
            id="returnOrderCode"
            required
            maxLength={60}
            value={orderCode}
            placeholder="VD: ORD101 hoặc POS3580"
            onChange={(e) => setOrderCode(e.target.value)}
          />
          <button type="submit" className="primary-button" disabled={loading}>
            {loading ? 'Đang kiểm tra…' : 'Kiểm tra điều kiện đổi trả'}
          </button>
        </form>

        {loading && <p role="status">Đang tải thông tin đơn hàng và sản phẩm đã giao…</p>}

        {eligibility && !loading && (
          <section className="tracking-detail" aria-labelledby="return-eligibility-heading">
            <div className="tracking-head">
              <div>
                <p className="eyebrow">{eligibility.orderCode}</p>
                <h2 id="return-eligibility-heading">Điều kiện đổi trả theo đơn</h2>
              </div>
              <span className={`returns-badge ${eligibility.withinReturnWindow ? 'ok' : 'warn'}`}>
                {eligibility.withinReturnWindow
                  ? `Trong hạn chính sách (${eligibility.returnWindowDays} ngày)`
                  : `Ngoài hạn ${eligibility.returnWindowDays} ngày (cần xét ngoại lệ UC57)`}
              </span>
            </div>

            {!eligibility.orderEligible && (
              <p role="alert" className="form-error">
                Đơn hàng hiện ở trạng thái {eligibility.orderStatus}, chưa hoàn tất giao hàng để lập đổi trả.
              </p>
            )}

            {eligibility.orderEligible && eligibility.items.every((i) => i.remainingQty <= 0) && (
              <p className="management-empty">
                Tất cả sản phẩm trên đơn hàng này đã được yêu cầu hoặc hoàn tất đổi trả hết số lượng đã giao.
              </p>
            )}

            {eligibility.orderEligible && eligibility.items.some((i) => i.remainingQty > 0) && (
              <form className="management-form" onSubmit={(e) => void handleSubmit(e)}>
                <div className="returns-item-list">
                  {eligibility.items.map((item) => (
                    <label
                      key={item.orderItemId}
                      className={`returns-item-option ${selectedItemId === item.orderItemId ? 'selected' : ''}`}
                    >
                      <span className="returns-checkbox">
                        <input
                          type="radio"
                          name="orderItemId"
                          value={item.orderItemId}
                          disabled={item.remainingQty <= 0}
                          checked={selectedItemId === item.orderItemId}
                          onChange={() => {
                            idempotencyKey.current = null;
                            setSelectedItemId(item.orderItemId);
                            setQuantity(1);
                            setFrameNumber(item.frameNumber ?? '');
                          }}
                        />
                        <strong>
                          {item.name} ({item.sku})
                        </strong>
                      </span>
                      <span>
                        Đã giao: {item.orderedQty} · Còn có thể trả: {item.remainingQty} · Đơn giá{' '}
                        {money(Number(item.unitPrice))}
                      </span>
                      {item.frameNumber && <span>Số khung: {item.frameNumber}</span>}
                    </label>
                  ))}
                </div>

                {chosenItem && (
                  <>
                    <label htmlFor="returnRequestType">Loại yêu cầu</label>
                    <select
                      id="returnRequestType"
                      value={requestType}
                      onChange={(e) => {
                        idempotencyKey.current = null;
                        setRequestType(e.target.value as 'RETURN' | 'EXCHANGE');
                      }}
                    >
                      <option value="RETURN">Trả hàng hoàn tiền</option>
                      <option value="EXCHANGE">Đổi sản phẩm</option>
                    </select>

                    <label htmlFor="returnQty">Số lượng trả (tối đa {chosenItem.remainingQty})</label>
                    <input
                      id="returnQty"
                      type="number"
                      min={1}
                      max={chosenItem.remainingQty}
                      required
                      disabled={chosenItem.productKind === 'VEHICLE'}
                      value={quantity}
                      onChange={(e) => {
                        idempotencyKey.current = null;
                        setQuantity(Math.max(1, Number(e.target.value) || 1));
                      }}
                    />

                    {chosenItem.productKind === 'VEHICLE' && (
                      <>
                        <label htmlFor="returnFrameNumber">Xác nhận số khung xe</label>
                        <input
                          id="returnFrameNumber"
                          required
                          value={frameNumber}
                          onChange={(e) => {
                            idempotencyKey.current = null;
                            setFrameNumber(e.target.value);
                          }}
                        />
                      </>
                    )}

                    <label htmlFor="returnReason">Lý do đổi trả</label>
                    <textarea
                      id="returnReason"
                      required
                      minLength={5}
                      maxLength={1000}
                      placeholder="Mô tả lỗi hoặc lý do yêu cầu đổi trả…"
                      value={reason}
                      onChange={(e) => {
                        idempotencyKey.current = null;
                        setReason(e.target.value);
                      }}
                    />

                    <label htmlFor="returnEvidenceUrl">Đường dẫn chứng từ / ảnh (tùy chọn)</label>
                    <input
                      id="returnEvidenceUrl"
                      maxLength={500}
                      placeholder="https://... hoặc reference:anh-kiem-tra"
                      value={evidenceUrl}
                      onChange={(e) => {
                        idempotencyKey.current = null;
                        setEvidenceUrl(e.target.value);
                      }}
                    />

                    <button type="submit" className="primary-button" disabled={submitting}>
                      {submitting ? 'Đang gửi yêu cầu…' : 'Gửi yêu cầu đổi trả'}
                    </button>
                  </>
                )}
              </form>
            )}

            {eligibility.existingReturns.length > 0 && (
              <div className="management-section">
                <h3>Yêu cầu đổi trả đã lập trên đơn ({eligibility.existingReturns.length})</h3>
                <div className="management-table-scroll">
                  <table className="management-table feedback-table">
                    <thead>
                      <tr>
                        <th>Mã phiếu</th>
                        <th>Loại</th>
                        <th>Số lượng</th>
                        <th>Trạng thái</th>
                        <th>QC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {eligibility.existingReturns.map((ret) => (
                        <tr key={ret.id}>
                          <td data-label="Mã phiếu">
                            <strong>{ret.code}</strong>
                            {createdId === ret.id && <small>Mới tạo ({createdCode})</small>}
                          </td>
                          <td data-label="Loại">{ret.requestType}</td>
                          <td data-label="Số lượng">
                            {ret.requestedQty}
                            {ret.approvedQty !== null ? ` (duyệt ${ret.approvedQty})` : ''}
                          </td>
                          <td data-label="Trạng thái">{returnStatusLabels[ret.status] ?? ret.status}</td>
                          <td data-label="QC">{ret.qcStatus ?? 'Chưa QC'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
