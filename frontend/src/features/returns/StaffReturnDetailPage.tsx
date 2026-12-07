import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { money } from '../products/products.api';
import {
  decideReturn,
  escalateReturnException,
  getStaffReturnDetail,
  receiveReturn,
  recordReturnQc,
  type ReturnDetail,
} from './returns.api';
import './returns.css';

export default function StaffReturnDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();
  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // UC51 decision form
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [approvedQty, setApprovedQty] = useState(1);
  const [decisionReason, setDecisionReason] = useState('');
  const decideKey = useRef<string | null>(null);

  // UC25 receive form
  const [proofValid, setProofValid] = useState(true);
  const [receiveFrame, setReceiveFrame] = useState('');
  const [conditionNote, setConditionNote] = useState('Đã kiểm đối chiếu chứng từ, nhập cách ly chờ QC');
  const [receiveEvidence, setReceiveEvidence] = useState('');
  const receiveKey = useRef<string | null>(null);

  // UC25/UC51 exception escalation form
  const [exceptionReason, setExceptionReason] = useState('');
  const [costResponsibility, setCostResponsibility] = useState<
    'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT'
  >('STORE_ABSORBED');
  const escalateKey = useRef<string | null>(null);

  // UC25 QC form
  const [qcDisposition, setQcDisposition] = useState<
    'RESTOCKABLE' | 'UNSELLABLE' | 'REJECT_RETURN'
  >('RESTOCKABLE');
  const [qcNote, setQcNote] = useState('');
  const qcKey = useRef<string | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getStaffReturnDetail(id);
      setDetail(data);
      setApprovedQty(data.requestedQty);
      setReceiveFrame(data.item.frameNumber ?? '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tải chi tiết đổi trả.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function handleDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      decideKey.current ??= crypto.randomUUID();
      const res = await decideReturn(
        detail.id,
        {
          decision,
          reason: decisionReason.trim(),
          ...(decision === 'APPROVED' ? { approvedQty } : {}),
        },
        session.csrfToken,
        decideKey.current,
      );
      setNotice(`Đã ghi nhận quyết định Manager: ${res.status} (số lượng duyệt ${res.approvedQty}).`);
      setDecisionReason('');
      decideKey.current = null;
      await loadDetail();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể duyệt đổi trả.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReceive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      receiveKey.current ??= crypto.randomUUID();
      const res = await receiveReturn(
        detail.id,
        {
          proofValid,
          ...(detail.item.productKind === 'VEHICLE' ? { frameNumber: receiveFrame.trim() } : {}),
          conditionNote: conditionNote.trim(),
          ...(receiveEvidence.trim() ? { evidenceUrl: receiveEvidence.trim() } : {}),
        },
        session.csrfToken,
        receiveKey.current,
      );
      setNotice(`Đã tiếp nhận hàng trả vào cách ly (${res.status} / QC ${res.qcStatus}). Tồn khả dụng chưa tăng.`);
      receiveKey.current = null;
      await loadDetail();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tiếp nhận hàng trả.');
    } finally {
      setBusy(false);
    }
  }

  async function handleEscalate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      escalateKey.current ??= crypto.randomUUID();
      const res = await escalateReturnException(
        detail.id,
        {
          reason: exceptionReason.trim(),
          costResponsibility,
        },
        session.csrfToken,
        escalateKey.current,
      );
      setNotice(`Đã trình yêu cầu ngoại lệ #${res.approvalId} tới Owner (UC57).`);
      setExceptionReason('');
      escalateKey.current = null;
      await loadDetail();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể trình ngoại lệ UC57.');
    } finally {
      setBusy(false);
    }
  }

  async function handleQc(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      qcKey.current ??= crypto.randomUUID();
      const res = await recordReturnQc(
        detail.id,
        { disposition: qcDisposition, qcNote: qcNote.trim() },
        session.csrfToken,
        qcKey.current,
      );
      setNotice(`Đã hoàn tất kiểm tra QC đổi trả: ${res.status} (${res.disposition}).`);
      setQcNote('');
      qcKey.current = null;
      await loadDetail();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể ghi nhận kết quả QC.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="management-main">
        <p role="status">Đang tải chi tiết phiếu đổi trả…</p>
      </main>
    );
  }

  if (!detail) {
    return (
      <main className="management-main">
        <Link className="management-back-link" to="/management/returns">
          ← Danh sách đổi trả
        </Link>
        <p role="alert" className="form-error">
          {error || 'Không tìm thấy phiếu đổi trả.'}
        </p>
      </main>
    );
  }

  const totalReturnGross = Number(detail.netReturnAmount) + Number(detail.taxReturnAmount);
  const hasExceptionPending = detail.approvals.some(
    (a) => a.approvalType === 'RETURN_EXCEPTION' && a.status === 'SUBMITTED',
  );
  const canManagerDecide =
    detail.capabilities?.canDecideStandard &&
    ['REQUESTED', 'RECEIVED_PENDING_APPROVAL'].includes(detail.status) &&
    !hasExceptionPending;
  const canReceive =
    detail.capabilities?.canReceive &&
    detail.receivedAt === null &&
    ['REQUESTED', 'APPROVED'].includes(detail.status);
  const canEscalate =
    (detail.capabilities?.canReceive || detail.capabilities?.canDecideStandard) &&
    ['REQUESTED', 'RECEIVED_PENDING_APPROVAL'].includes(detail.status) &&
    !hasExceptionPending;
  const canQc =
    detail.capabilities?.canQc &&
    detail.status === 'APPROVED' &&
    detail.receivedAt !== null &&
    detail.qcStatus === 'PENDING';
  const hasAdjustmentInvoice = detail.invoices.some((i) => i.invoiceType === 'ADJUSTMENT');
  const hasOriginalInvoice = detail.invoices.some((i) => i.invoiceType === 'ORIGINAL');
  const firstPayment = detail.payments[0] ?? null;

  return (
    <main className="management-main">
      <Link className="management-back-link" to="/management/returns">
        ← Danh sách đổi trả
      </Link>

      <div className="management-title-row">
        <div>
          <p className="eyebrow">Hậu mãi / Đổi trả #{detail.id}</p>
          <h1>Phiếu {detail.code}</h1>
          <p>
            Trạng thái: <span className="returns-badge">{detail.status}</span>
          </p>
        </div>
        <span className={`returns-badge ${detail.order.withinReturnWindow ? 'ok' : 'warn'}`}>
          {detail.order.withinReturnWindow
            ? `Trong hạn ${detail.order.returnWindowDays} ngày`
            : `Ngoài hạn ${detail.order.returnWindowDays} ngày`}
        </span>
      </div>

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

      <section className="returns-card management-section">
        <h2>Thông tin đơn và dòng hàng</h2>
        <div className="returns-meta-grid">
          <div className="returns-meta-item">
            <span>Đơn hàng gốc</span>
            <strong>
              {detail.order.code} ({detail.order.channel} · {detail.order.status})
            </strong>
          </div>
          <div className="returns-meta-item">
            <span>Sản phẩm</span>
            <strong>
              {detail.item.sku} — {detail.item.name}
            </strong>
          </div>
          <div className="returns-meta-item">
            <span>Số lượng / Serial</span>
            <strong>
              Yêu cầu {detail.requestedQty}
              {detail.approvedQty !== null ? ` · Duyệt ${detail.approvedQty}` : ''}
              {detail.item.frameNumber ? ` · Khung ${detail.item.frameNumber}` : ''}
            </strong>
          </div>
          <div className="returns-meta-item">
            <span>Hoàn doanh thu / VAT / Giá vốn</span>
            <strong>
              {money(Number(detail.netReturnAmount))} + VAT {money(Number(detail.taxReturnAmount))}{' '}
              (Giá vốn {money(Number(detail.cogsReversalAmount))})
            </strong>
          </div>
        </div>
        <p>
          <strong>Lý do khách/quầy nêu:</strong> {detail.reason ?? 'Không có'}
        </p>
        {detail.evidenceUrl && (
          <p>
            <strong>Bằng chứng:</strong> {detail.evidenceUrl}
          </p>
        )}
      </section>

      <div className="returns-grid">
        {canManagerDecide && (
          <section className="returns-card" aria-label="Duyệt đổi trả thông thường UC51">
            <h2>Phê duyệt đổi trả thông thường (UC51)</h2>
            {!detail.order.withinReturnWindow && (
              <p className="returns-badge warn">
                Quá hạn {detail.order.returnWindowDays} ngày: Manager chỉ có thể từ chối hoặc trình Owner duyệt ngoại lệ UC57.
              </p>
            )}
            <form className="management-form" onSubmit={(e) => void handleDecision(e)}>
              <label htmlFor="uc51-decision">Quyết định Manager</label>
              <select
                id="uc51-decision"
                value={decision}
                onChange={(e) => {
                  decideKey.current = null;
                  setDecision(e.target.value as 'APPROVED' | 'REJECTED');
                }}
              >
                <option value="APPROVED" disabled={!detail.order.withinReturnWindow}>
                  Phê duyệt đổi trả thông thường
                </option>
                <option value="REJECTED">Từ chối đổi trả</option>
              </select>

              {decision === 'APPROVED' && detail.item.productKind !== 'VEHICLE' && (
                <>
                  <label htmlFor="uc51-qty">Số lượng phê duyệt (1..{detail.requestedQty})</label>
                  <input
                    id="uc51-qty"
                    type="number"
                    min={1}
                    max={detail.requestedQty}
                    required
                    value={approvedQty}
                    onChange={(e) => {
                      decideKey.current = null;
                      setApprovedQty(Math.max(1, Number(e.target.value) || 1));
                    }}
                  />
                </>
              )}

              <label htmlFor="uc51-reason">Lý do quyết định</label>
              <textarea
                id="uc51-reason"
                required
                minLength={5}
                value={decisionReason}
                onChange={(e) => {
                  decideKey.current = null;
                  setDecisionReason(e.target.value);
                }}
                placeholder="Đủ chứng từ, serial và nằm trong hạn chính sách…"
              />

              <button
                type="submit"
                className={decision === 'REJECTED' ? 'returns-danger-button' : 'primary-button'}
                disabled={busy}
              >
                {busy ? 'Đang lưu…' : 'Xác nhận quyết định UC51'}
              </button>
            </form>
          </section>
        )}

        {canReceive && (
          <section className="returns-card" aria-label="Tiếp nhận hàng đổi trả UC25">
            <h2>Tiếp nhận hàng trả vào cách ly (UC25)</h2>
            <p>
              Hàng nhận lại được chuyển vào kho cách ly (chưa tăng tồn khả dụng) cho tới khi hoàn tất duyệt và QC.
            </p>
            <form className="management-form" onSubmit={(e) => void handleReceive(e)}>
              <label className="returns-checkbox">
                <input
                  type="checkbox"
                  checked={proofValid}
                  onChange={(e) => {
                    receiveKey.current = null;
                    setProofValid(e.target.checked);
                  }}
                />
                Xác nhận chứng từ gốc & sản phẩm thực nhận khớp nhau
              </label>

              {detail.item.productKind === 'VEHICLE' && (
                <>
                  <label htmlFor="uc25-frame">Đối chiếu số khung xe thực nhận</label>
                  <input
                    id="uc25-frame"
                    required
                    value={receiveFrame}
                    onChange={(e) => {
                      receiveKey.current = null;
                      setReceiveFrame(e.target.value);
                    }}
                  />
                </>
              )}

              <label htmlFor="uc25-condition">Biên bản tình trạng khi nhận</label>
              <textarea
                id="uc25-condition"
                required
                minLength={3}
                value={conditionNote}
                onChange={(e) => {
                  receiveKey.current = null;
                  setConditionNote(e.target.value);
                }}
              />

              <label htmlFor="uc25-evidence">Bằng chứng đính kèm (tùy chọn)</label>
              <input
                id="uc25-evidence"
                value={receiveEvidence}
                onChange={(e) => {
                  receiveKey.current = null;
                  setReceiveEvidence(e.target.value);
                }}
              />

              <button type="submit" className="primary-button" disabled={busy}>
                {busy ? 'Đang tiếp nhận…' : 'Xác nhận tiếp nhận & cách ly'}
              </button>
            </form>
          </section>
        )}

        {canQc && (
          <section className="returns-card" aria-label="Kiểm tra chất lượng hàng đổi trả UC25">
            <h2>Kiểm tra QC hàng đổi trả (UC25)</h2>
            <p>
              Hoàn tất QC sẽ tính chính xác doanh thu giảm, hoàn thuế VAT và cập nhật tồn kho (hoặc giữ cách ly nếu hư hỏng có duyệt ngoại lệ UC57).
            </p>
            <form className="management-form" onSubmit={(e) => void handleQc(e)}>
              <label htmlFor="uc25-qc-disposition">Kết luận phân loại QC</label>
              <select
                id="uc25-qc-disposition"
                value={qcDisposition}
                onChange={(e) => {
                  qcKey.current = null;
                  setQcDisposition(
                    e.target.value as 'RESTOCKABLE' | 'UNSELLABLE' | 'REJECT_RETURN',
                  );
                }}
              >
                <option value="RESTOCKABLE">Đạt chuẩn — Nhập lại tồn bán được (AVAILABLE)</option>
                <option value="UNSELLABLE">
                  Hư hỏng — Giữ cách ly không bán lại (cần ngoại lệ UC57)
                </option>
                <option value="REJECT_RETURN">
                  Không đạt — Từ chối trả hàng, hoàn trả lại hàng cho khách
                </option>
              </select>

              <label htmlFor="uc25-qc-note">Ghi chú kết quả kiểm tra QC</label>
              <textarea
                id="uc25-qc-note"
                required
                minLength={5}
                value={qcNote}
                onChange={(e) => {
                  qcKey.current = null;
                  setQcNote(e.target.value);
                }}
                placeholder="Kiểm tra ngoại quan, phanh/pin và phụ kiện đầy đủ…"
              />

              <button type="submit" className="primary-button" disabled={busy}>
                {busy ? 'Đang hoàn tất QC…' : 'Hoàn tất kiểm tra QC'}
              </button>
            </form>
          </section>
        )}

        {canEscalate && (
          <section className="returns-card" aria-label="Trình Owner duyệt ngoại lệ UC57">
            <h2>Trình duyệt ngoại lệ Owner (UC57)</h2>
            <p>
              Dùng khi đơn quá hạn chính sách hoặc hàng đổi trả có hư hỏng cần Owner quyết định ngoại lệ và chịu chi phí.
            </p>
            <form className="management-form" onSubmit={(e) => void handleEscalate(e)}>
              <label htmlFor="uc25-exc-resp">Phân bổ trách nhiệm chi phí</label>
              <select
                id="uc25-exc-resp"
                value={costResponsibility}
                onChange={(e) => {
                  escalateKey.current = null;
                  setCostResponsibility(
                    e.target.value as
                      | 'STORE_ABSORBED'
                      | 'CUSTOMER_SHARED'
                      | 'MANUFACTURER_DEFECT',
                  );
                }}
              >
                <option value="STORE_ABSORBED">Cửa hàng chịu chi phí ngoại lệ</option>
                <option value="MANUFACTURER_DEFECT">Lỗi nhà sản xuất</option>
                <option value="CUSTOMER_SHARED">Khách hàng cùng chia sẻ chi phí</option>
              </select>

              <label htmlFor="uc25-exc-reason">Căn cứ trình ngoại lệ</label>
              <textarea
                id="uc25-exc-reason"
                required
                minLength={5}
                value={exceptionReason}
                onChange={(e) => {
                  escalateKey.current = null;
                  setExceptionReason(e.target.value);
                }}
              />

              <button type="submit" className="returns-secondary-button" disabled={busy}>
                {busy ? 'Đang gửi…' : 'Trình Owner duyệt ngoại lệ UC57'}
              </button>
            </form>
          </section>
        )}
      </div>

      {detail.status === 'COMPLETED' && detail.qcStatus === 'PASSED' && (
        <section className="management-section returns-card">
          <h2>Đối chiếu tài chính, hoàn tiền (UC42) & điều chỉnh chứng từ (UC22)</h2>
          <p>
            Tồn kho và hoàn tiền là hai nghiệp vụ độc lập. Thực hiện lập phiếu hoàn tiền và chứng từ điều chỉnh từ đơn hoàn tất bên dưới:
          </p>
          <div className="returns-actions-row">
            {firstPayment && detail.capabilities?.canRefund && (
              <Link
                className="primary-button"
                to={`/management/refunds/new?paymentId=${encodeURIComponent(firstPayment.id)}&returnRequestId=${encodeURIComponent(detail.id)}&amount=${encodeURIComponent(String(Math.round(totalReturnGross)))}`}
              >
                Tạo yêu cầu hoàn tiền UC42 ({money(totalReturnGross)})
              </Link>
            )}
            {hasOriginalInvoice && !hasAdjustmentInvoice && detail.capabilities?.canAdjustInvoice && (
              <Link
                className="returns-secondary-button"
                to={`/management/invoices/new?orderId=${encodeURIComponent(detail.order.id)}&invoiceType=ADJUSTMENT&returnRequestId=${encodeURIComponent(detail.id)}`}
              >
                Lập chứng từ điều chỉnh UC22
              </Link>
            )}
          </div>

          {detail.invoices.length > 0 && (
            <p style={{ marginTop: 14 }}>
              <strong>Chứng từ liên quan:</strong>{' '}
              {detail.invoices.map((inv) => (
                <Link key={inv.id} to={`/management/invoices/${inv.id}`} style={{ marginRight: 12 }}>
                  {inv.code} ({inv.invoiceType}: {money(Number(inv.totalAmount))})
                </Link>
              ))}
            </p>
          )}
          {detail.refunds.length > 0 && (
            <p>
              <strong>Khoản hoàn tiền (UC42):</strong>{' '}
              {detail.refunds.map((rf) => (
                <Link key={rf.id} to={`/management/refunds/${rf.id}`} style={{ marginRight: 12 }}>
                  #{rf.id} ({rf.status}: {money(Number(rf.amount))})
                </Link>
              ))}
            </p>
          )}
        </section>
      )}

      <section className="management-section">
        <h2>Lịch sử phê duyệt & nhật ký đổi trả</h2>
        {detail.approvals.length > 0 && (
          <div className="management-table-scroll" style={{ marginBottom: 16 }}>
            <table className="management-table feedback-table">
              <thead>
                <tr>
                  <th>Mã duyệt</th>
                  <th>Loại</th>
                  <th>Trạng thái</th>
                  <th>Người đề xuất / Duyệt</th>
                  <th>Lý do</th>
                </tr>
              </thead>
              <tbody>
                {detail.approvals.map((a) => (
                  <tr key={a.id}>
                    <td data-label="Mã duyệt">#{a.id}</td>
                    <td data-label="Loại">{a.approvalType}</td>
                    <td data-label="Trạng thái">{a.status}</td>
                    <td data-label="Người đề xuất / Duyệt">
                      Đề xuất: {a.requesterName}
                      {a.approverName ? ` · Duyệt: ${a.approverName}` : ''}
                    </td>
                    <td data-label="Lý do">{a.reason ?? 'Chờ duyệt'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {detail.audits.length > 0 && (
          <div className="management-table-scroll">
            <table className="management-table feedback-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Thao tác</th>
                  <th>Tài khoản</th>
                  <th>Thời điểm</th>
                </tr>
              </thead>
              <tbody>
                {detail.audits.map((log) => (
                  <tr key={log.id}>
                    <td data-label="ID">#{log.id}</td>
                    <td data-label="Thao tác">{log.action}</td>
                    <td data-label="Tài khoản">{log.actor ?? 'Khách/Ẩn danh'}</td>
                    <td data-label="Thời điểm">
                      {new Date(log.occurredAt).toLocaleString('vi-VN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
