import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatMoney } from '../promotions/promotions.api';
import {
  formatRepairDateTime,
  getRepairDetail,
  getRepairOptions,
  issueRepairPart,
  quoteRepairTicket,
  recordRepairConsent,
  recordRepairProgress,
  repairStatusLabels,
  returnRepairPart,
  updateRepairStatus,
  type RepairDetail,
  type RepairOptionsResponse,
} from './repairs.api';
import '../warranties/warranties.css';

const NEXT_STATUS_BY_CURRENT: Record<string, 'IN_PROGRESS' | 'QC_DONE' | 'READY' | 'DELIVERED'> = {
  RECEIVED: 'IN_PROGRESS',
  WAITING_APPROVAL: 'IN_PROGRESS',
  IN_PROGRESS: 'QC_DONE',
  QC_DONE: 'READY',
  READY: 'DELIVERED',
};

export default function StaffRepairDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();

  const [detail, setDetail] = useState<RepairDetail | null>(null);
  const [options, setOptions] = useState<RepairOptionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // UC35 Quote & Consent state
  const [quotedCost, setQuotedCost] = useState('0');
  const [quoteDiagnosis, setQuoteDiagnosis] = useState('');
  const quoteOp = useRef<{ fingerprint: string; key: string } | null>(null);

  const [approvalRef, setApprovalRef] = useState('');
  const [consentNote, setConsentNote] = useState('');
  const consentOp = useRef<{ fingerprint: string; key: string } | null>(null);

  // UC35 Status advancement state
  const [statusNote, setStatusNote] = useState('');
  const statusOp = useRef<{ fingerprint: string; key: string } | null>(null);

  // UC36 Parts state
  const [partProductId, setPartProductId] = useState('');
  const [partQty, setPartQty] = useState('1');
  const [chargeParty, setChargeParty] = useState<'STORE' | 'CUSTOMER'>('CUSTOMER');
  const partIssueOp = useRef<{ fingerprint: string; key: string } | null>(null);

  const [returnProductId, setReturnProductId] = useState('');
  const [returnQty, setReturnQty] = useState('1');
  const [returnNote, setReturnNote] = useState('');
  const partReturnOp = useRef<{ fingerprint: string; key: string } | null>(null);

  // UC37 Progress state
  const [progressStatus, setProgressStatus] = useState<
    'RECEIVED' | 'WAITING_APPROVAL' | 'IN_PROGRESS' | 'QC_DONE' | 'READY' | 'DELIVERED'
  >('IN_PROGRESS');
  const [progressNote, setProgressNote] = useState('');
  const [oldSerial, setOldSerial] = useState('');
  const [newSerial, setNewSerial] = useState('');
  const progressOp = useRef<{ fingerprint: string; key: string } | null>(null);

  async function load(preserveNotice = false) {
    if (!id) return;
    setLoading(true);
    setError('');
    if (!preserveNotice) setNotice('');
    try {
      const [det, opts] = await Promise.all([getRepairDetail(id), getRepairOptions()]);
      setDetail(det);
      setOptions(opts);
      setQuotedCost(det.quotedCost ?? '0');
      setQuoteDiagnosis(det.diagnosis ?? '');
      setChargeParty(det.isWarranty ? 'STORE' : 'CUSTOMER');
      if (opts.accessories.length > 0 && !partProductId) {
        setPartProductId(opts.accessories[0].id);
      }
      const firstReturnable = det.partSummary.find((p) => p.netQty > 0);
      if (firstReturnable) {
        setReturnProductId(firstReturnable.productId);
      } else {
        setReturnProductId('');
      }
      const nextStep = NEXT_STATUS_BY_CURRENT[det.status] ?? (det.status as typeof progressStatus);
      setProgressStatus(nextStep);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được chi tiết phiếu sửa chữa.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  async function handleQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy) return;
    const payload = {
      quotedCost: quotedCost.trim(),
      ...(quoteDiagnosis.trim() ? { diagnosis: quoteDiagnosis.trim() } : {}),
    };
    const fp = JSON.stringify(payload);
    if (quoteOp.current?.fingerprint !== fp) {
      quoteOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await quoteRepairTicket(detail.id, payload, session.csrfToken, quoteOp.current.key);
      quoteOp.current = null;
      setNotice(`Đã cập nhật báo giá v${res.quoteVersion}: ${formatMoney(res.quotedCost)}.`);
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể cập nhật báo giá sửa chữa.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConsent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy) return;
    const payload = {
      customerApprovalRef: approvalRef.trim(),
      expectedQuoteVersion: detail.quoteVersion,
      ...(consentNote.trim() ? { note: consentNote.trim() } : {}),
    };
    const fp = JSON.stringify(payload);
    if (consentOp.current?.fingerprint !== fp) {
      consentOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await recordRepairConsent(
        detail.id,
        payload,
        session.csrfToken,
        consentOp.current.key,
      );
      consentOp.current = null;
      setApprovalRef('');
      setConsentNote('');
      setNotice(`Đã lưu xác nhận đồng ý báo giá v${res.approvedQuoteVersion} từ khách.`);
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể ghi nhận khách đồng ý báo giá.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAdvanceStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy) return;
    const target = NEXT_STATUS_BY_CURRENT[detail.status];
    if (!target) return;
    const payload = {
      status: target,
      ...(statusNote.trim() ? { note: statusNote.trim() } : {}),
    };
    const fp = JSON.stringify(payload);
    if (statusOp.current?.fingerprint !== fp) {
      statusOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await updateRepairStatus(detail.id, payload, session.csrfToken, statusOp.current.key);
      statusOp.current = null;
      setStatusNote('');
      setNotice(`Đã chuyển phiếu ${res.code} sang trạng thái ${res.status}.`);
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể cập nhật trạng thái phiếu sửa.');
    } finally {
      setBusy(false);
    }
  }

  async function handleIssuePart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy || !partProductId) return;
    const qty = Number(partQty);
    if (!Number.isInteger(qty) || qty <= 0) {
      setError('Số lượng xuất phụ tùng phải là số nguyên >= 1.');
      return;
    }
    const payload = { productId: partProductId, quantity: qty, chargeParty };
    const fp = JSON.stringify(payload);
    if (partIssueOp.current?.fingerprint !== fp) {
      partIssueOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await issueRepairPart(
        detail.id,
        payload,
        session.csrfToken,
        partIssueOp.current.key,
      );
      partIssueOp.current = null;
      setNotice(
        `Đã xuất ${res.quantity} ${res.sku} (${formatMoney(res.unitCost)}/đv) · Tổng vật tư: ${formatMoney(res.ticketTotalCost)}.`,
      );
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xuất phụ tùng sửa chữa.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReturnPart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy || !returnProductId) return;
    const qty = Number(returnQty);
    if (!Number.isInteger(qty) || qty <= 0) {
      setError('Số lượng hoàn phụ tùng phải là số nguyên >= 1.');
      return;
    }
    const payload = {
      productId: returnProductId,
      quantity: qty,
      ...(returnNote.trim() ? { note: returnNote.trim() } : {}),
    };
    const fp = JSON.stringify(payload);
    if (partReturnOp.current?.fingerprint !== fp) {
      partReturnOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await returnRepairPart(
        detail.id,
        payload,
        session.csrfToken,
        partReturnOp.current.key,
      );
      partReturnOp.current = null;
      setReturnNote('');
      setNotice(
        `Đã hoàn ${res.returnedQuantity} ${res.sku} về kho · Còn lại trên phiếu: ${res.netRemainingAfterReturn}.`,
      );
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể hoàn phụ tùng về kho.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordProgress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy) return;
    const payload = {
      status: progressStatus,
      note: progressNote.trim(),
      ...(oldSerial.trim() ? { oldComponentSerial: oldSerial.trim() } : {}),
      ...(newSerial.trim() ? { newComponentSerial: newSerial.trim() } : {}),
    };
    const fp = JSON.stringify(payload);
    if (progressOp.current?.fingerprint !== fp) {
      progressOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await recordRepairProgress(
        detail.id,
        payload,
        session.csrfToken,
        progressOp.current.key,
      );
      progressOp.current = null;
      setProgressNote('');
      setOldSerial('');
      setNewSerial('');
      setNotice(`Đã ghi mốc tiến độ ${res.status} vào nhật ký sửa chữa.`);
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể ghi nhận tiến độ sửa chữa.');
    } finally {
      setBusy(false);
    }
  }

  const nextStatus = detail ? NEXT_STATUS_BY_CURRENT[detail.status] : undefined;
  const hasReturnableParts = Boolean(detail?.partSummary.some((p) => p.netQty > 0));

  return (
    <main className="management-main">
      <div className="management-title-row">
        <div>
          <p className="eyebrow">Kỹ thuật · UC35 / UC36 / UC37</p>
          <h1>{detail ? `Phiếu sửa chữa ${detail.code}` : 'Chi tiết phiếu sửa chữa'}</h1>
        </div>
        <Link className="warranty-secondary-button" to="/management/repairs">
          Quay lại danh sách sửa chữa
        </Link>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading && <p role="status">Đang tải chi tiết phiếu sửa chữa…</p>}

      {!loading && detail && (
        <div className="warranty-grid">
          <article className="warranty-card">
            <p className="eyebrow">Thông tin phiếu &amp; linh kiện</p>
            <h2>{detail.vehicle.productName}</h2>
            <p>
              <span className="warranty-badge">
                {repairStatusLabels[detail.status] ?? detail.status}
              </span>{' '}
              <span className={`warranty-badge ${detail.isWarranty ? '' : 'warn'}`}>
                {detail.isWarranty ? 'Bảo hành miễn phí' : 'Dịch vụ tính phí'}
              </span>
            </p>
            <div className="warranty-meta-grid">
              <div className="warranty-meta-item">
                <span>Số khung xe</span>
                <strong>{detail.vehicle.frameNumber}</strong>
              </div>
              <div className="warranty-meta-item">
                <span>Báo giá (v{detail.quoteVersion})</span>
                <strong>{detail.quotedCost ? formatMoney(detail.quotedCost) : '0 ₫'}</strong>
              </div>
              <div className="warranty-meta-item">
                <span>Tổng chi phí vật tư</span>
                <strong>{detail.totalCost ? formatMoney(detail.totalCost) : '0 ₫'}</strong>
              </div>
              <div className="warranty-meta-item">
                <span>Xác nhận khách hàng</span>
                <strong>
                  {detail.approvedQuoteVersion === detail.quoteVersion && detail.customerApprovalRef
                    ? `Đã duyệt v${detail.approvedQuoteVersion} (${detail.customerApprovalRef})`
                    : detail.isWarranty
                      ? 'Diện bảo hành'
                      : 'Chưa xác nhận báo giá'}
                </strong>
              </div>
            </div>

            <div className="warranty-policy-box">
              <p><strong>Chẩn đoán:</strong> {detail.diagnosis ?? '—'}</p>
              {detail.intakeNote && <p><strong>Ghi chú tiếp nhận:</strong> {detail.intakeNote}</p>}
              <p><strong>Tiếp nhận lúc:</strong> {formatRepairDateTime(detail.receivedAt)}</p>
              {detail.deliveredAt && <p><strong>Bàn giao lúc:</strong> {formatRepairDateTime(detail.deliveredAt)}</p>}
              {detail.warrantyRequest && (
                <p>
                  <strong>Liên kết yêu cầu bảo hành:</strong>{' '}
                  <Link to={`/management/warranties/${detail.warrantyRequest.id}`}>
                    {detail.warrantyRequest.code}
                  </Link>{' '}
                  ({detail.warrantyRequest.eligibilityStatus ?? '—'})
                </p>
              )}
            </div>

            <h3>Phụ tùng đã xuất / hoàn (UC36)</h3>
            {detail.partSummary.length === 0 ? (
              <p className="warranty-note">Chưa có phụ tùng nào được xuất cho phiếu này.</p>
            ) : (
              <div className="warranty-table-wrap" tabIndex={0} role="region" aria-label="Bảng phụ tùng sửa chữa">
                <table className="management-table">
                  <thead>
                    <tr>
                      <th>SKU / Tên</th>
                      <th>Đã xuất</th>
                      <th>Đã hoàn</th>
                      <th>Đang giữ</th>
                      <th>Đơn giá vốn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.partSummary.map((part) => (
                      <tr key={part.productId}>
                        <td>
                          <strong>{part.sku}</strong>
                          <small>{part.name}</small>
                        </td>
                        <td>{part.issuedQty}</td>
                        <td>{part.returnedQty}</td>
                        <td><strong>{part.netQty}</strong></td>
                        <td>{part.latestUnitCost ? formatMoney(part.latestUnitCost) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <h3 style={{ marginTop: 18 }}>Tiến độ sửa chữa (UC37 · Bất biến)</h3>
            {detail.progress.length === 0 ? (
              <p className="warranty-note">Chưa có bản ghi tiến độ nào.</p>
            ) : (
              <ul className="warranty-timeline">
                {detail.progress.map((step) => (
                  <li key={step.id}>
                    <strong>{repairStatusLabels[step.status] ?? step.status}</strong> ·{' '}
                    <span>{step.actor ?? 'Hệ thống'}</span> ·{' '}
                    <small>{formatRepairDateTime(step.occurredAt)}</small>
                    <p>{step.note ?? '—'}</p>
                    {(step.oldComponentSerial || step.newComponentSerial) && (
                      <small>
                        Serial cũ: {step.oldComponentSerial ?? '—'} → Serial mới: {step.newComponentSerial ?? '—'}
                      </small>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="warranty-card">
            <p className="eyebrow">Thao tác kỹ thuật viên</p>
            <h2>Điều phối, vật tư &amp; tiến độ</h2>

            {!detail.isWarranty &&
              detail.capabilities.canManageRepair &&
              !['READY', 'DELIVERED'].includes(detail.status) && (
                <form className="management-form" onSubmit={handleQuote}>
                  <h3>1. Cập nhật chẩn đoán &amp; báo giá (UC35)</h3>
                  <label>
                    Số tiền báo giá (VND)
                    <input
                      type="text"
                      value={quotedCost}
                      onChange={(e) => setQuotedCost(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Chẩn đoán cập nhật (tùy chọn)
                    <input
                      type="text"
                      value={quoteDiagnosis}
                      onChange={(e) => setQuoteDiagnosis(e.target.value)}
                    />
                  </label>
                  <button className="primary-button" type="submit" disabled={busy}>
                    {busy ? 'Đang lưu…' : 'Cập nhật báo giá cho khách'}
                  </button>
                </form>
              )}

            {!detail.isWarranty &&
              detail.capabilities.canManageRepair &&
              detail.status === 'WAITING_APPROVAL' && (
                <form className="management-form" onSubmit={handleConsent}>
                  <h3>2. Lưu xác nhận đồng ý báo giá v{detail.quoteVersion} (UC35)</h3>
                  <label>
                    Mã / bằng chứng khách hàng đồng ý
                    <input
                      type="text"
                      value={approvalRef}
                      onChange={(e) => setApprovalRef(e.target.value)}
                      placeholder="VD: ZALO-APPROVE-01 hoặc chữ ký phiếu #12"
                      minLength={3}
                      required
                    />
                  </label>
                  <label>
                    Ghi chú bổ sung (tùy chọn)
                    <input
                      type="text"
                      value={consentNote}
                      onChange={(e) => setConsentNote(e.target.value)}
                    />
                  </label>
                  <button className="primary-button" type="submit" disabled={busy}>
                    {busy ? 'Đang lưu…' : 'Xác nhận khách đồng ý báo giá'}
                  </button>
                </form>
              )}

            {detail.capabilities.canManageRepair && nextStatus && (
              <form className="management-form" onSubmit={handleAdvanceStatus}>
                <h3>Chuyển bước trạng thái tiếp theo (UC35)</h3>
                <p className="warranty-note">
                  Chuyển sang: <strong>{repairStatusLabels[nextStatus] ?? nextStatus} ({nextStatus})</strong>
                </p>
                <label>
                  Ghi chú chuyển trạng thái
                  <input
                    type="text"
                    value={statusNote}
                    onChange={(e) => setStatusNote(e.target.value)}
                    placeholder="VD: Bắt đầu thay linh kiện / Đã kiểm tra QC chạy thử"
                  />
                </label>
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? 'Đang cập nhật…' : `Chuyển trạng thái → ${nextStatus}`}
                </button>
              </form>
            )}

            {detail.capabilities.canManageParts && detail.status === 'IN_PROGRESS' && (
              <form className="management-form" onSubmit={handleIssuePart}>
                <h3>Xuất phụ tùng sửa chữa (UC36)</h3>
                <label>
                  Chọn phụ tùng (ACCESSORY)
                  <select
                    value={partProductId}
                    onChange={(e) => setPartProductId(e.target.value)}
                    required
                  >
                    <option value="">— Chọn phụ tùng —</option>
                    {options?.accessories.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.sku} · {acc.name} (khả dụng: {acc.availableQty})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Số lượng xuất
                  <input
                    type="number"
                    min={1}
                    value={partQty}
                    onChange={(e) => setPartQty(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Bên chịu chi phí
                  <select
                    value={chargeParty}
                    onChange={(e) => setChargeParty(e.target.value as 'STORE' | 'CUSTOMER')}
                  >
                    <option value="STORE">Cửa hàng / Bảo hành (STORE)</option>
                    <option value="CUSTOMER">Khách hàng (CUSTOMER)</option>
                  </select>
                </label>
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? 'Đang xuất kho…' : 'Xác nhận xuất phụ tùng'}
                </button>
              </form>
            )}

            {detail.capabilities.canManageParts &&
              ['IN_PROGRESS', 'QC_DONE'].includes(detail.status) &&
              hasReturnableParts && (
                <form className="management-form" onSubmit={handleReturnPart}>
                  <h3>Hoàn phụ tùng dư về kho (UC36)</h3>
                  <label>
                    Phụ tùng hoàn về kho
                    <select
                      value={returnProductId}
                      onChange={(e) => setReturnProductId(e.target.value)}
                      required
                    >
                      {detail.partSummary
                        .filter((p) => p.netQty > 0)
                        .map((p) => (
                          <option key={p.productId} value={p.productId}>
                            {p.sku} · {p.name} (đang giữ: {p.netQty})
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Số lượng hoàn
                    <input
                      type="number"
                      min={1}
                      value={returnQty}
                      onChange={(e) => setReturnQty(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Lý do hoàn phụ tùng (tùy chọn)
                    <input
                      type="text"
                      value={returnNote}
                      onChange={(e) => setReturnNote(e.target.value)}
                    />
                  </label>
                  <button className="warranty-secondary-button" type="submit" disabled={busy}>
                    {busy ? 'Đang hoàn kho…' : 'Hoàn phụ tùng về kho'}
                  </button>
                </form>
              )}

            {detail.capabilities.canUpdateProgress && detail.status !== 'DELIVERED' && (
              <form className="management-form" onSubmit={handleRecordProgress}>
                <h3>Ghi nhật ký tiến độ sửa chữa (UC37)</h3>
                <label>
                  Trạng thái mốc tiến độ
                  <select
                    value={progressStatus}
                    onChange={(e) =>
                      setProgressStatus(
                        e.target.value as
                          | 'RECEIVED'
                          | 'WAITING_APPROVAL'
                          | 'IN_PROGRESS'
                          | 'QC_DONE'
                          | 'READY'
                          | 'DELIVERED',
                      )
                    }
                  >
                    <option value="IN_PROGRESS">IN_PROGRESS — Đang sửa chữa</option>
                    <option value="QC_DONE">QC_DONE — Đã kiểm tra chất lượng</option>
                    <option value="READY">READY — Sẵn sàng bàn giao</option>
                    <option value="DELIVERED">DELIVERED — Đã bàn giao</option>
                  </select>
                </label>
                <label>
                  Ghi chú công việc / kết quả kiểm tra (tối thiểu 3 ký tự)
                  <textarea
                    rows={3}
                    value={progressNote}
                    onChange={(e) => setProgressNote(e.target.value)}
                    placeholder="VD: Đã kiểm tra chạy thử ổn định 5km, phanh ăn..."
                    minLength={3}
                    required
                  />
                </label>
                <label>
                  Serial linh kiện cũ tháo ra (tùy chọn)
                  <input
                    type="text"
                    value={oldSerial}
                    onChange={(e) => setOldSerial(e.target.value)}
                    placeholder="VD: BAT-OLD-001"
                  />
                </label>
                <label>
                  Serial linh kiện mới thay thế (tùy chọn)
                  <input
                    type="text"
                    value={newSerial}
                    onChange={(e) => setNewSerial(e.target.value)}
                    placeholder="VD: BAT-NEW-009"
                  />
                </label>
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? 'Đang lưu tiến độ…' : 'Cập nhật tiến độ sửa chữa (UC37)'}
                </button>
              </form>
            )}
          </article>
        </div>
      )}
    </main>
  );
}
