import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import {
  assessWarrantyRequest,
  eligibilityLabels,
  escalateWarrantyException,
  formatWarrantyDateTime,
  getStaffWarrantyRequestDetail,
  receiveWarrantyRequest,
  responsibilityLabels,
  warrantyRequestStatusLabels,
  warrantyStatusLabels,
  type StaffWarrantyDetail,
} from './warranties.api';
import './warranties.css';

export default function StaffWarrantyDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();

  const [detail, setDetail] = useState<StaffWarrantyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // UC33 receive form state
  const [verified, setVerified] = useState(true);
  const [receiveFrame, setReceiveFrame] = useState('');
  const [condition, setCondition] = useState('');
  const [accessoriesNote, setAccessoriesNote] = useState('');
  const [receiveEvidenceUrl, setReceiveEvidenceUrl] = useState('');
  const receiveOp = useRef<{ fingerprint: string; key: string } | null>(null);

  // UC34 assessment form state
  const [componentScope, setComponentScope] = useState<'VEHICLE' | 'BATTERY' | 'MOTOR' | 'OTHER'>('VEHICLE');
  const [eligible, setEligible] = useState(true);
  const [assessEvidence, setAssessEvidence] = useState('');
  const [assessReason, setAssessReason] = useState('');
  const [assessEvidenceUrl, setAssessEvidenceUrl] = useState('');
  const assessOp = useRef<{ fingerprint: string; key: string } | null>(null);

  // Escalate UC57 form state
  const [excReason, setExcReason] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [costResponsibility, setCostResponsibility] = useState<
    'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT'
  >('STORE_ABSORBED');
  const [excEvidenceUrl, setExcEvidenceUrl] = useState('');
  const excOp = useRef<{ fingerprint: string; key: string } | null>(null);

  async function load(preserveNotice = false) {
    if (!id) return;
    setLoading(true);
    setError('');
    if (!preserveNotice) setNotice('');
    try {
      const res = await getStaffWarrantyRequestDetail(id);
      setDetail(res);
      setReceiveFrame(res.vehicle.frame_number);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được chi tiết yêu cầu bảo hành.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  async function handleReceive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy) return;
    const payload = {
      verified,
      frameNumber: receiveFrame.trim() || undefined,
      condition: condition.trim(),
      accessoriesNote: accessoriesNote.trim() || undefined,
      evidenceUrl: receiveEvidenceUrl.trim() || undefined,
    };
    const fp = JSON.stringify(payload);
    if (receiveOp.current?.fingerprint !== fp) {
      receiveOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await receiveWarrantyRequest(detail.id, payload, session.csrfToken, receiveOp.current.key);
      setNotice(`Đã tiếp nhận xe cho phiếu ${detail.code} (trạng thái RECEIVED).`);
      receiveOp.current = null;
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể ghi nhận tiếp nhận xe bảo hành.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAssess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy) return;
    const payload = {
      eligible,
      componentScope,
      evidence: assessEvidence.trim(),
      reason: assessReason.trim(),
      evidenceUrl: assessEvidenceUrl.trim() || undefined,
    };
    const fp = JSON.stringify(payload);
    if (assessOp.current?.fingerprint !== fp) {
      assessOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await assessWarrantyRequest(
        detail.id,
        payload,
        session.csrfToken,
        assessOp.current.key,
      );
      setNotice(
        `Đã lưu đánh giá kỹ thuật UC34 cho ${res.code}: ${eligibilityLabels[res.eligibilityStatus] ?? res.eligibilityStatus}.`,
      );
      assessOp.current = null;
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lưu kết luận kiểm tra điều kiện.');
    } finally {
      setBusy(false);
    }
  }

  async function handleEscalate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy) return;
    const payload = {
      reason: excReason.trim(),
      estimatedCost: estimatedCost.trim() || undefined,
      costResponsibility,
      evidenceUrl: excEvidenceUrl.trim() || undefined,
    };
    const fp = JSON.stringify(payload);
    if (excOp.current?.fingerprint !== fp) {
      excOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await escalateWarrantyException(
        detail.id,
        payload,
        session.csrfToken,
        excOp.current.key,
      );
      setNotice(
        `Đã trình ngoại lệ #${res.approvalId} lên Owner (UC57). Kết luận kỹ thuật ban đầu vẫn giữ nguyên.`,
      );
      excOp.current = null;
      await load(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể trình ngoại lệ bảo hành.');
    } finally {
      setBusy(false);
    }
  }

  const activeScopeEval =
    detail && componentScope !== 'OTHER'
      ? componentScope === 'VEHICLE'
        ? detail.coverageEvaluation.vehicle
        : componentScope === 'BATTERY'
          ? detail.coverageEvaluation.battery
          : detail.coverageEvaluation.motor
      : null;

  const hasOpenOrApprovedException = Boolean(
    detail?.approvals.some(
      (a) => a.approvalType === 'WARRANTY_EXCEPTION' && (a.status === 'SUBMITTED' || a.status === 'APPROVED'),
    ),
  );

  return (
    <main className="management-main">
      <div className="management-title-row">
        <div>
          <p className="eyebrow">Hậu mãi · UC33 / UC34</p>
          <h1>{detail ? `Yêu cầu bảo hành ${detail.code}` : 'Chi tiết yêu cầu bảo hành'}</h1>
        </div>
        <Link className="warranty-secondary-button" to="/management/warranties">
          Quay lại danh sách bảo hành
        </Link>
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading && <p role="status">Đang tải chi tiết yêu cầu bảo hành…</p>}

      {!loading && detail && (
        <div className="warranty-grid">
          <article className="warranty-card">
            <p className="eyebrow">Hồ sơ tiếp nhận &amp; đánh giá</p>
            <h2>Thông tin xe và hiện trạng</h2>
            <p>
              <span className="warranty-badge">
                {warrantyRequestStatusLabels[detail.status] ?? detail.status}
              </span>{' '}
              {detail.eligibilityStatus && (
                <span className={`warranty-badge ${detail.eligibilityStatus === 'INELIGIBLE' ? 'warn' : ''}`}>
                  {eligibilityLabels[detail.eligibilityStatus] ?? detail.eligibilityStatus}
                </span>
              )}
            </p>
            <div className="warranty-meta-grid">
              <div className="warranty-meta-item">
                <span>Số khung</span>
                <strong>{detail.vehicle.frame_number}</strong>
              </div>
              <div className="warranty-meta-item">
                <span>Sản phẩm</span>
                <strong>{detail.vehicle.name} ({detail.vehicle.sku})</strong>
              </div>
              <div className="warranty-meta-item">
                <span>Tiếp nhận lúc</span>
                <strong>{formatWarrantyDateTime(detail.receivedAt)}</strong>
              </div>
              <div className="warranty-meta-item">
                <span>Chính sách gốc</span>
                <strong>
                  {detail.warranty
                    ? `${detail.warranty.policyVersion} (${warrantyStatusLabels[detail.warranty.status] ?? detail.warranty.status})`
                    : 'Không có sổ bảo hành'}
                </strong>
              </div>
            </div>

            <div className="warranty-policy-box">
              <p><strong>Mô tả ban đầu:</strong> {detail.description}</p>
              {detail.eligibilityReason && (
                <p><strong>Kết luận kỹ thuật (UC34):</strong> {detail.eligibilityReason}</p>
              )}
              {detail.evidenceUrl && (
                <p><strong>Minh chứng:</strong> {detail.evidenceUrl}</p>
              )}
            </div>

            {detail.warranty && (
              <div className="warranty-policy-box">
                <p>
                  <strong>Hạn bảo hành (kiểm tra theo ngày {detail.coverageEvaluation.vehicle.checkDate}):</strong>
                </p>
                <p>
                  Khung xe đến {detail.warranty.endDate} ·{' '}
                  {detail.coverageEvaluation.vehicle.withinTerm ? 'Còn hạn' : 'Ngoài hạn / Không hiệu lực'}
                </p>
                <p>
                  Pin đến {detail.warranty.batteryWarrantyEnd ?? '—'} ·{' '}
                  {detail.coverageEvaluation.battery.withinTerm ? 'Còn hạn' : 'Ngoài hạn / Không áp dụng'}
                </p>
                <p>
                  Động cơ đến {detail.warranty.motorWarrantyEnd ?? '—'} ·{' '}
                  {detail.coverageEvaluation.motor.withinTerm ? 'Còn hạn' : 'Ngoài hạn / Không áp dụng'}
                </p>
                <p><strong>Điều khoản:</strong> {detail.warranty.terms}</p>
              </div>
            )}

            <h3>Hồ sơ ngoại lệ UC57</h3>
            {detail.approvals.length === 0 ? (
              <p className="warranty-note">Chưa có đề xuất ngoại lệ nào.</p>
            ) : (
              <ul className="warranty-timeline">
                {detail.approvals.map((app) => (
                  <li key={app.id}>
                    <strong>#{app.id}</strong> · {app.approvalType} · <span>{app.status}</span>
                    {app.payload && typeof app.payload.costResponsibility === 'string' && (
                      <span> · {responsibilityLabels[app.payload.costResponsibility] ?? app.payload.costResponsibility}</span>
                    )}
                    {app.reason && <p>Quyết định Owner: {app.reason}</p>}
                    {detail.capabilities.canDecideException && (
                      <div style={{ marginTop: 6 }}>
                        <Link className="warranty-secondary-button" to={`/management/after-sales-exceptions/${app.id}`}>
                          Mở màn hình Owner UC57
                        </Link>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <h3 style={{ marginTop: 18 }}>Nhật ký kiểm tra</h3>
            {detail.audits.length === 0 ? (
              <p className="warranty-note">Chưa có nhật ký xử lý.</p>
            ) : (
              <ul className="warranty-timeline">
                {detail.audits.map((log) => (
                  <li key={log.id}>
                    <strong>{log.action}</strong> · {log.actor ?? 'Khách / Hệ thống'} ·{' '}
                    <small>{formatWarrantyDateTime(log.occurredAt)}</small>
                  </li>
                ))}
              </ul>
            )}
          </article>

          <article className="warranty-card">
            <p className="eyebrow">Thao tác nghiệp vụ</p>
            <h2>Xử lý theo bước quy trình</h2>

            {detail.status === 'SUBMITTED' && detail.capabilities.canReceive && (
              <form className="management-form" onSubmit={handleReceive}>
                <h3>1. Tiếp nhận xe bảo hành (UC33)</h3>
                <label className="warranty-checkbox">
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => setVerified(e.target.checked)}
                  />
                  <span>Xác nhận người mang xe và số khung thực tế khớp chứng từ</span>
                </label>
                <label>
                  Đối chiếu số khung thực tế
                  <input
                    type="text"
                    value={receiveFrame}
                    onChange={(e) => setReceiveFrame(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Biên bản tình trạng xe khi nhận
                  <textarea
                    rows={3}
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    placeholder="VD: Thân vỏ trầy nhẹ bên phải, tem niêm phong pin còn nguyên..."
                    minLength={3}
                    required
                  />
                </label>
                <label>
                  Phụ kiện đi kèm (sạc, chìa khóa...)
                  <input
                    type="text"
                    value={accessoriesNote}
                    onChange={(e) => setAccessoriesNote(e.target.value)}
                    placeholder="VD: 1 bộ sạc + 2 chìa cơ"
                  />
                </label>
                <label>
                  Ảnh/biên bản tiếp nhận (tùy chọn)
                  <input
                    type="text"
                    value={receiveEvidenceUrl}
                    onChange={(e) => setReceiveEvidenceUrl(e.target.value)}
                  />
                </label>
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? 'Đang xử lý…' : 'Xác nhận tiếp nhận xe (RECEIVED)'}
                </button>
              </form>
            )}

            {detail.status === 'RECEIVED' && detail.capabilities.canAssess && (
              <form className="management-form" onSubmit={handleAssess}>
                <h3>2. Kiểm tra điều kiện theo chính sách (UC34)</h3>
                <label>
                  Bộ phận hư hỏng cần đối chiếu chính sách
                  <select
                    value={componentScope}
                    onChange={(e) => {
                      const next = e.target.value as 'VEHICLE' | 'BATTERY' | 'MOTOR' | 'OTHER';
                      setComponentScope(next);
                      if (next === 'OTHER') {
                        setEligible(false);
                      } else {
                        const evalBranch =
                          next === 'VEHICLE'
                            ? detail.coverageEvaluation.vehicle
                            : next === 'BATTERY'
                              ? detail.coverageEvaluation.battery
                              : detail.coverageEvaluation.motor;
                        setEligible(evalBranch.withinTerm);
                      }
                    }}
                  >
                    <option value="VEHICLE">Khung xe / tổng thể (VEHICLE)</option>
                    <option value="BATTERY">Pin / ắc quy (BATTERY)</option>
                    <option value="MOTOR">Động cơ (MOTOR)</option>
                    <option value="OTHER">Hư hỏng ngoài phạm vi / người dùng (OTHER)</option>
                  </select>
                </label>
                {activeScopeEval ? (
                  <p className="warranty-note">
                    Chính sách tự động: {activeScopeEval.withinTerm ? 'Còn hạn hợp lệ' : 'Không còn hạn hoặc chưa có sổ bảo hành'} (hạn bộ phận: {activeScopeEval.coverageEndDate ?? 'Không có'}).
                  </p>
                ) : (
                  <p className="warranty-note">
                    Hạng mục OTHER không thuộc diện bảo hành mặc định theo chính sách.
                  </p>
                )}
                <label>
                  Kết luận đánh giá kỹ thuật
                  <select
                    value={eligible ? 'ELIGIBLE' : 'INELIGIBLE'}
                    onChange={(e) => setEligible(e.target.value === 'ELIGIBLE')}
                  >
                    <option value="ELIGIBLE">ELIGIBLE — Đủ điều kiện bảo hành miễn phí</option>
                    <option value="INELIGIBLE">INELIGIBLE — Không đủ điều kiện / Ngoài chính sách</option>
                  </select>
                </label>
                <label>
                  Bằng chứng kiểm tra kỹ thuật (tối thiểu 5 ký tự)
                  <textarea
                    rows={3}
                    value={assessEvidence}
                    onChange={(e) => setAssessEvidence(e.target.value)}
                    placeholder="VD: Đo nội trở cell pin 120mOhm, không có dấu hiệu ngập nước..."
                    minLength={5}
                    required
                  />
                </label>
                <label>
                  Lý do kết luận (tối thiểu 5 ký tự)
                  <textarea
                    rows={3}
                    value={assessReason}
                    onChange={(e) => setAssessReason(e.target.value)}
                    placeholder="VD: Lỗi cell pin trong thời hạn bảo hành pin..."
                    minLength={5}
                    required
                  />
                </label>
                <label>
                  Đường dẫn biên bản ảnh (tùy chọn)
                  <input
                    type="text"
                    value={assessEvidenceUrl}
                    onChange={(e) => setAssessEvidenceUrl(e.target.value)}
                  />
                </label>
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? 'Đang lưu…' : 'Lưu kết luận kiểm tra (ASSESSED)'}
                </button>
              </form>
            )}

            {detail.status === 'ASSESSED' &&
              (detail.capabilities.canAssess || detail.capabilities.canReceive) &&
              !hasOpenOrApprovedException && (
                <form className="management-form" onSubmit={handleEscalate}>
                  <h3>3. Trình duyệt ngoại lệ bảo hành (UC57)</h3>
                  <p className="warranty-note">
                    Khi cần Owner phê duyệt ngoại lệ chi phí/thời hạn, kết luận kỹ thuật (UC34) vẫn được giữ nguyên sau khi Owner quyết định.
                  </p>
                  <label>
                    Lý do / căn cứ đề xuất ngoại lệ
                    <textarea
                      rows={3}
                      value={excReason}
                      onChange={(e) => setExcReason(e.target.value)}
                      placeholder="VD: Xe vừa hết hạn bảo hành pin 5 ngày nhưng lỗi thuộc lô cell cần hỗ trợ giữ chân khách..."
                      minLength={5}
                      required
                    />
                  </label>
                  <label>
                    Chi phí dự kiến (VND, tùy chọn)
                    <input
                      type="text"
                      value={estimatedCost}
                      onChange={(e) => setEstimatedCost(e.target.value)}
                      placeholder="VD: 1500000"
                    />
                  </label>
                  <label>
                    Đề xuất bên chịu chi phí
                    <select
                      value={costResponsibility}
                      onChange={(e) =>
                        setCostResponsibility(
                          e.target.value as 'STORE_ABSORBED' | 'CUSTOMER_SHARED' | 'MANUFACTURER_DEFECT',
                        )
                      }
                    >
                      <option value="STORE_ABSORBED">Cửa hàng chịu chi phí</option>
                      <option value="CUSTOMER_SHARED">Khách hàng đồng chi trả</option>
                      <option value="MANUFACTURER_DEFECT">Lỗi nhà sản xuất</option>
                    </select>
                  </label>
                  <label>
                    Đường dẫn chứng từ đính kèm (tùy chọn)
                    <input
                      type="text"
                      value={excEvidenceUrl}
                      onChange={(e) => setExcEvidenceUrl(e.target.value)}
                    />
                  </label>
                  <button className="primary-button" type="submit" disabled={busy}>
                    {busy ? 'Đang gửi…' : 'Trình Owner duyệt ngoại lệ (UC57)'}
                  </button>
                </form>
              )}

            {detail.status === 'ASSESSED' && hasOpenOrApprovedException && (
              <p className="warranty-note">
                Yêu cầu này đã được trình hoặc đã có quyết định ngoại lệ UC57 từ Owner. Bạn có thể chuyển sang lập phiếu sửa chữa bên dưới.
              </p>
            )}

            {detail.status === 'ASSESSED' && detail.capabilities.canRepair && (
              <div style={{ marginTop: 18 }}>
                <h3>Lập phiếu sửa chữa (UC35)</h3>
                {detail.repairTickets.length > 0 ? (
                  <ul className="warranty-timeline">
                    {detail.repairTickets.map((t) => (
                      <li key={t.id}>
                        <strong>{t.code}</strong> · {t.status} · {t.isWarranty ? 'Bảo hành' : 'Có phí'}{' '}
                        <Link to={`/management/repairs/${t.id}`}>Mở phiếu sửa chữa</Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Link
                    className="primary-button"
                    to={`/management/repairs?warrantyRequestId=${detail.id}&frame=${encodeURIComponent(detail.vehicle.frame_number)}`}
                  >
                    Lập phiếu sửa chữa (UC35)
                  </Link>
                )}
              </div>
            )}
          </article>
        </div>
      )}
    </main>
  );
}
