import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatMoney } from '../promotions/promotions.api';
import {
  createRepairTicket,
  formatRepairDateTime,
  getRepairOptions,
  listRepairs,
  repairStatusLabels,
  type RepairOptionsResponse,
  type StaffRepairListResponse,
} from './repairs.api';
import '../warranties/warranties.css';

const REPAIR_PERMISSIONS = ['UC35', 'UC36', 'UC37'];

export default function StaffRepairsPage() {
  const session = useOutletContext<AuthSession>();
  const navigate = useNavigate();
  const canAccess =
    session.sessionScope === 'FULL' &&
    session.permissions.some((p) => REPAIR_PERMISSIONS.includes(p));

  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const search = params.get('search') ?? '';
  const rawPage = params.get('page') ?? '1';
  const page = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;
  const presetWrId = params.get('warrantyRequestId') ?? '';
  const presetFrame = params.get('frame') ?? '';

  const [filterStatus, setFilterStatus] = useState(status);
  const [filterSearch, setFilterSearch] = useState(search);
  const [data, setData] = useState<StaffRepairListResponse | null>(null);
  const [options, setOptions] = useState<RepairOptionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Create form state
  const [warrantyRequestId, setWarrantyRequestId] = useState(presetWrId);
  const [frameNumber, setFrameNumber] = useState(presetFrame);
  const [isWarranty, setIsWarranty] = useState(Boolean(presetWrId));
  const [diagnosis, setDiagnosis] = useState('');
  const [intakeNote, setIntakeNote] = useState('');
  const [quotedCost, setQuotedCost] = useState('0');
  const createOp = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    if (!canAccess) {
      setLoading(false);
      setError('Tài khoản không có quyền truy cập phiếu sửa chữa.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setFilterStatus(status);
    setFilterSearch(search);
    Promise.all([listRepairs(page, status, search), getRepairOptions()])
      .then(([listRes, optRes]) => {
        if (!active) return;
        setData(listRes);
        setOptions(optRes);
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được danh sách phiếu sửa chữa.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canAccess, page, status, search]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: Record<string, string> = { page: '1' };
    if (filterStatus) next.status = filterStatus;
    if (filterSearch.trim()) next.search = filterSearch.trim();
    setParams(next);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.capabilities.canManageRepair || creating) return;
    const payload: {
      warrantyRequestId?: string;
      frameNumber?: string;
      isWarranty: boolean;
      diagnosis: string;
      intakeNote?: string;
      quotedCost?: string;
    } = {
      ...(warrantyRequestId ? { warrantyRequestId } : {}),
      ...(frameNumber.trim() ? { frameNumber: frameNumber.trim() } : {}),
      isWarranty,
      diagnosis: diagnosis.trim(),
      ...(intakeNote.trim() ? { intakeNote: intakeNote.trim() } : {}),
      ...(!isWarranty ? { quotedCost: quotedCost.trim() || '0' } : {}),
    };
    const fp = JSON.stringify(payload);
    if (createOp.current?.fingerprint !== fp) {
      createOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }
    setCreating(true);
    setError('');
    setNotice('');
    try {
      const created = await createRepairTicket(
        payload,
        session.csrfToken,
        createOp.current.key,
      );
      createOp.current = null;
      setNotice(`Đã lập phiếu sửa chữa ${created.code} (${created.status}).`);
      navigate(`/management/repairs/${created.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lập phiếu sửa chữa.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <main className="management-main">
      <div className="management-title-row">
        <div>
          <p className="eyebrow">Kỹ thuật · UC35 / UC36 / UC37</p>
          <h1>Quản lý phiếu sửa chữa &amp; phụ tùng</h1>
        </div>
        <Link className="warranty-secondary-button" to="/management/warranties">
          Xem yêu cầu bảo hành
        </Link>
      </div>

      <section className="warranty-card" style={{ marginBottom: 18 }}>
        <form className="warranty-toolbar" onSubmit={applyFilters}>
          <label>
            Trạng thái phiếu
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value="">Tất cả trạng thái</option>
              <option value="WAITING_APPROVAL">Chờ khách duyệt báo giá</option>
              <option value="IN_PROGRESS">Đang sửa chữa</option>
              <option value="QC_DONE">Đã kiểm tra QC</option>
              <option value="READY">Sẵn sàng bàn giao</option>
              <option value="DELIVERED">Đã bàn giao</option>
            </select>
          </label>
          <label>
            Tìm mã REP / WR / Số khung
            <input
              type="text"
              value={filterSearch}
              onChange={(e) => setFilterSearch(e.target.value)}
              placeholder="REP001, WR001, EBM-..."
            />
          </label>
          <button className="primary-button" type="submit">Lọc phiếu sửa</button>
        </form>
      </section>

      {data?.capabilities.canManageRepair && (
        <section className="warranty-card" style={{ marginBottom: 18 }}>
          <p className="eyebrow">UC35 · Lập phiếu sửa chữa mới</p>
          <h2>Tạo phiếu sửa bảo hành hoặc sửa dịch vụ có phí</h2>
          <form className="management-form" onSubmit={handleCreate}>
            <label>
              Liên kết yêu cầu bảo hành đã đánh giá UC34 (tùy chọn)
              <select
                value={warrantyRequestId}
                onChange={(e) => {
                  const chosenId = e.target.value;
                  setWarrantyRequestId(chosenId);
                  const found = options?.assessedClaims.find((c) => c.id === chosenId);
                  if (found) {
                    setFrameNumber(found.frameNumber);
                    setIsWarranty(
                      found.eligibilityStatus === 'ELIGIBLE' ||
                        found.exceptionStatus === 'APPROVED',
                    );
                  } else {
                    setIsWarranty(false);
                  }
                }}
              >
                <option value="">— Không gắn yêu cầu bảo hành (Sửa dịch vụ lẻ) —</option>
                {options?.assessedClaims.map((claim) => (
                  <option key={claim.id} value={claim.id}>
                    {claim.code} · {claim.frameNumber} · {claim.eligibilityStatus ?? 'CHƯA ĐG'}
                    {claim.exceptionStatus === 'APPROVED' ? ' (UC57 Đã duyệt ngoại lệ)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Số khung xe cần sửa
              <input
                type="text"
                value={frameNumber}
                onChange={(e) => setFrameNumber(e.target.value)}
                placeholder="VD: EBM-DEMO-0001"
                required={!warrantyRequestId}
              />
            </label>
            <label className="warranty-checkbox">
              <input
                type="checkbox"
                checked={isWarranty}
                onChange={(e) => setIsWarranty(e.target.checked)}
              />
              <span>Sửa chữa diện bảo hành miễn phí (bắt buộc gắn phiếu UC34 ELIGIBLE hoặc UC57 APPROVED)</span>
            </label>
            {!isWarranty && (
              <label>
                Báo giá dự kiến ban đầu (VND)
                <input
                  type="text"
                  value={quotedCost}
                  onChange={(e) => setQuotedCost(e.target.value)}
                  placeholder="VD: 350000"
                  required
                />
              </label>
            )}
            <label>
              Chẩn đoán kỹ thuật ban đầu (tối thiểu 5 ký tự)
              <textarea
                rows={3}
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                placeholder="VD: Hỏng bộ điều tốc / cần thay má phanh sau..."
                minLength={5}
                required
              />
            </label>
            <label>
              Ghi chú tiếp nhận xưởng (tùy chọn)
              <input
                type="text"
                value={intakeNote}
                onChange={(e) => setIntakeNote(e.target.value)}
                placeholder="VD: Xe giữ lại qua đêm, khách đồng ý liên hệ qua ĐT"
              />
            </label>
            <button className="primary-button" type="submit" disabled={creating}>
              {creating ? 'Đang lập phiếu…' : 'Lập phiếu sửa chữa (UC35)'}
            </button>
          </form>
        </section>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading && <p role="status">Đang tải danh sách phiếu sửa chữa…</p>}

      {!loading && data && (
        <section className="warranty-card">
          <h2>Danh sách phiếu sửa chữa ({data.total})</h2>
          {data.tickets.length === 0 ? (
            <p className="warranty-note">Chưa có phiếu sửa chữa nào khớp bộ lọc.</p>
          ) : (
            <div className="warranty-table-wrap" tabIndex={0} role="region" aria-label="Bảng danh sách phiếu sửa chữa">
              <table className="management-table">
                <thead>
                  <tr>
                    <th>Mã phiếu</th>
                    <th>Xe &amp; Số khung</th>
                    <th>Loại &amp; Nguồn</th>
                    <th>Báo giá / Vốn vật tư</th>
                    <th>Trạng thái</th>
                    <th>Tiếp nhận</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tickets.map((row) => (
                    <tr key={row.id}>
                      <td><strong>{row.code}</strong></td>
                      <td>
                        <div>{row.frameNumber}</div>
                        <small>{row.productName} ({row.sku})</small>
                      </td>
                      <td>
                        <div>{row.isWarranty ? 'Bảo hành' : 'Dịch vụ tính phí'}</div>
                        {row.warrantyRequestCode && <small>Nguồn: {row.warrantyRequestCode}</small>}
                      </td>
                      <td>
                        <div>
                          Báo giá v{row.quoteVersion}:{' '}
                          {row.quotedCost ? formatMoney(row.quotedCost) : '0 ₫'}
                        </div>
                        <small>
                          Vật tư: {row.totalCost ? formatMoney(row.totalCost) : '0 ₫'}
                        </small>
                      </td>
                      <td>
                        <span className="warranty-badge">
                          {repairStatusLabels[row.status] ?? row.status}
                        </span>
                      </td>
                      <td>{formatRepairDateTime(row.receivedAt)}</td>
                      <td>
                        <Link className="warranty-secondary-button" to={`/management/repairs/${row.id}`}>
                          Xử lý phiếu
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
                if (status) next.status = status;
                if (search) next.search = search;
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
                if (status) next.status = status;
                if (search) next.search = search;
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
