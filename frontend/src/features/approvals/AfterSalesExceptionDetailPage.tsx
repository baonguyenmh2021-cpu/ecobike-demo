import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatMoney } from '../promotions/promotions.api';
import {
  eligibilityLabels,
  formatWarrantyDateTime,
  responsibilityLabels,
  warrantyRequestStatusLabels,
} from '../warranties/warranties.api';
import {
  decideAfterSalesException,
  getAfterSalesExceptionDetail,
  type AfterSalesExceptionDetail,
} from './after-sales-exceptions.api';
import '../warranties/warranties.css';

export default function AfterSalesExceptionDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();
  const canDecide =
    session.sessionScope === 'FULL' && session.permissions.includes('UC57');

  const [detail, setDetail] = useState<AfterSalesExceptionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [costResponsibility, setCostResponsibility] = useState<
    'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT'
  >('STORE_ABSORBED');
  const [approvedQty, setApprovedQty] = useState('');
  const [evidence, setEvidence] = useState('');
  const [reason, setReason] = useState('');
  const opRef = useRef<{ fingerprint: string; key: string } | null>(null);

  async function load(preserveNotice = false) {
    if (!id) return;
    setLoading(true);
    setError('');
    if (!preserveNotice) setNotice('');
    try {
      const res = await getAfterSalesExceptionDetail(id);
      setDetail(res);
      setCostResponsibility(res.costResponsibility);
      if (res.returnRequest) {
        setApprovedQty(String(res.returnRequest.requestedQty));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được hồ sơ ngoại lệ.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || !canDecide || busy) return;

    const payload: {
      decision: 'APPROVED' | 'REJECTED';
      reason: string;
      costResponsibility: 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT';
      approvedQty?: number;
      evidence?: string;
    } = {
      decision,
      reason: reason.trim(),
      costResponsibility,
      evidence: evidence.trim() || undefined,
    };

    if (detail.approvalType === 'RETURN_EXCEPTION' && decision === 'APPROVED') {
      const parsed = Number(approvedQty);
      if (Number.isInteger(parsed) && parsed > 0) {
        payload.approvedQty = parsed;
      }
    }

    const fp = JSON.stringify(payload);
    if (opRef.current?.fingerprint !== fp) {
      opRef.current = { fingerprint: fp, key: crypto.randomUUID() };
    }

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await decideAfterSalesException(
        detail.id,
        payload,
        session.csrfToken,
        opRef.current.key,
      );
      setNotice(
        `Đã lưu quyết định ngoại lệ #${res.approvalId} (${res.status}) · Trách nhiệm: ${responsibilityLabels[res.costResponsibility] ?? res.costResponsibility}.`,
      );
      opRef.current = null;
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lưu quyết định ngoại lệ UC57.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="management-main">
      <div className="management-title-row">
        <div>
          <p className="eyebrow">Owner · UC57</p>
          <h1>{detail ? `Hồ sơ ngoại lệ #${detail.id}` : 'Chi tiết hồ sơ ngoại lệ'}</h1>
        </div>
        <Link className="warranty-secondary-button" to="/management/after-sales-exceptions">
          Quay lại danh sách ngoại lệ
        </Link>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading && <p role="status">Đang tải hồ sơ ngoại lệ…</p>}

      {!loading && detail && (
        <div className="warranty-grid">
          <article className="warranty-card">
            <p className="eyebrow">Thông tin đề xuất ngoại lệ</p>
            <h2>
              {detail.approvalType === 'WARRANTY_EXCEPTION'
                ? 'Ngoại lệ bảo hành'
                : 'Ngoại lệ đổi trả'}
            </h2>
            <p>
              <span className={`warranty-badge ${detail.status === 'REJECTED' || detail.expired ? 'warn' : ''}`}>
                {detail.status}
                {detail.status === 'SUBMITTED' && detail.expired ? ' (Đã hết hạn)' : ''}
              </span>{' '}
              <span className="warranty-badge">
                {responsibilityLabels[detail.costResponsibility] ?? detail.costResponsibility}
              </span>
            </p>
            <div className="warranty-meta-grid">
              <div className="warranty-meta-item">
                <span>Người trình đề xuất</span>
                <strong>{detail.requesterName}</strong>
              </div>
              <div className="warranty-meta-item">
                <span>Giá trị dự kiến</span>
                <strong>
                  {detail.requestedAmount ? formatMoney(detail.requestedAmount) : 'Chưa ước tính'}
                </strong>
              </div>
              <div className="warranty-meta-item">
                <span>Ngày trình</span>
                <strong>{formatWarrantyDateTime(detail.createdAt)}</strong>
              </div>
              <div className="warranty-meta-item">
                <span>Hạn phê duyệt</span>
                <strong>{formatWarrantyDateTime(detail.expiresAt)}</strong>
              </div>
            </div>

            {typeof detail.requestPayload.outOfPolicyReason === 'string' && (
              <div className="warranty-policy-box">
                <p><strong>Căn cứ đề xuất ngoại lệ:</strong> {detail.requestPayload.outOfPolicyReason}</p>
              </div>
            )}

            {detail.warrantyRequest && (
              <div className="warranty-policy-box">
                <p>
                  <strong>Phiếu bảo hành gốc:</strong> {detail.warrantyRequest.code} (
                  {warrantyRequestStatusLabels[detail.warrantyRequest.status] ?? detail.warrantyRequest.status})
                </p>
                <p>
                  <strong>Số khung / Sản phẩm:</strong> {detail.warrantyRequest.frameNumber} ·{' '}
                  {detail.warrantyRequest.productName} ({detail.warrantyRequest.sku})
                </p>
                <p>
                  <strong>Kết luận kỹ thuật UC34 (được bảo toàn):</strong>{' '}
                  {detail.warrantyRequest.eligibilityStatus
                    ? eligibilityLabels[detail.warrantyRequest.eligibilityStatus] ?? detail.warrantyRequest.eligibilityStatus
                    : '—'}
                </p>
                <p><strong>Lý do kỹ thuật:</strong> {detail.warrantyRequest.eligibilityReason ?? '—'}</p>
                <p><strong>Sổ bảo hành:</strong> {detail.warrantyRequest.policyVersion ?? 'Không có'} (đến {detail.warrantyRequest.endDate ?? '—'})</p>
              </div>
            )}

            {detail.returnRequest && (
              <div className="warranty-policy-box">
                <p>
                  <strong>Phiếu đổi trả gốc:</strong> {detail.returnRequest.code} · Đơn {detail.returnRequest.orderCode}
                </p>
                <p>
                  <strong>Sản phẩm:</strong> {detail.returnRequest.productName} ({detail.returnRequest.sku}) · SL yêu cầu:{' '}
                  {detail.returnRequest.requestedQty}
                </p>
                <p>
                  <strong>Trạng thái hiện tại:</strong> {detail.returnRequest.status} · QC: {detail.returnRequest.qcStatus ?? 'Chưa QC'}
                </p>
                <p><strong>Lý do đổi trả:</strong> {detail.returnRequest.reason}</p>
              </div>
            )}

            {detail.decidedAt && (
              <div className="warranty-policy-box">
                <p>
                  <strong>Người quyết định:</strong> {detail.approverName ?? 'Owner'} lúc{' '}
                  {formatWarrantyDateTime(detail.decidedAt)}
                </p>
                <p><strong>Lý do quyết định:</strong> {detail.reason}</p>
                {detail.decisionEvidence && <p><strong>Chứng từ bổ sung:</strong> {detail.decisionEvidence}</p>}
              </div>
            )}
          </article>

          <article className="warranty-card">
            <p className="eyebrow">Quyết định của Owner (UC57)</p>
            <h2>Phê duyệt hoặc từ chối ngoại lệ</h2>
            {!canDecide ? (
              <p className="warranty-note">Chỉ Owner có quyền UC57 mới được phép ra quyết định.</p>
            ) : detail.status !== 'SUBMITTED' ? (
              <p className="warranty-note">
                Hồ sơ đã có quyết định cuối ({detail.status}); dữ liệu phê duyệt là bất biến.
              </p>
            ) : detail.expired ? (
              <p className="form-error" role="alert">Hồ sơ đã quá hạn hiệu lực và không thể phê duyệt.</p>
            ) : (
              <form className="management-form" onSubmit={handleSubmit}>
                <label>
                  Quyết định của Owner
                  <select
                    value={decision}
                    onChange={(e) => setDecision(e.target.value as 'APPROVED' | 'REJECTED')}
                  >
                    <option value="APPROVED">APPROVED — Chấp thuận xử lý ngoại lệ</option>
                    <option value="REJECTED">REJECTED — Từ chối ngoại lệ</option>
                  </select>
                </label>
                <label>
                  Trách nhiệm chi phí
                  <select
                    value={costResponsibility}
                    onChange={(e) =>
                      setCostResponsibility(
                        e.target.value as 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT',
                      )
                    }
                  >
                    <option value="STORE_ABSORBED">Cửa hàng chịu chi phí (STORE_ABSORBED)</option>
                    <option value="CUSTOMER_SHARED">Khách hàng đồng chi trả (CUSTOMER_SHARED)</option>
                    <option value="MANUFACTURER_DEFECT">Lỗi nhà sản xuất (MANUFACTURER_DEFECT)</option>
                  </select>
                </label>
                {detail.approvalType === 'RETURN_EXCEPTION' && decision === 'APPROVED' && detail.returnRequest && (
                  <label>
                    Số lượng duyệt đổi trả (tối đa {detail.returnRequest.requestedQty})
                    <input
                      type="number"
                      min={1}
                      max={detail.returnRequest.requestedQty}
                      value={approvedQty}
                      onChange={(e) => setApprovedQty(e.target.value)}
                      required
                    />
                  </label>
                )}
                <label>
                  Lý do / căn cứ quyết định (tối thiểu 5 ký tự)
                  <textarea
                    rows={4}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Ghi rõ căn cứ thương mại/hậu mãi khi duyệt hoặc từ chối..."
                    minLength={5}
                    required
                  />
                </label>
                <label>
                  Ghi chú chứng từ xác minh (tùy chọn)
                  <input
                    type="text"
                    value={evidence}
                    onChange={(e) => setEvidence(e.target.value)}
                    placeholder="VD: Biên bản xác nhận tình trạng xe với khách..."
                  />
                </label>
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? 'Đang lưu quyết định…' : 'Xác nhận quyết định UC57'}
                </button>
              </form>
            )}
          </article>
        </div>
      )}
    </main>
  );
}
