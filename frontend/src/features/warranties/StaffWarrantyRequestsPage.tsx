import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import {
  createStaffWarrantyRequest,
  eligibilityLabels,
  formatWarrantyDateTime,
  listStaffWarrantyRequests,
  warrantyRequestStatusLabels,
  type StaffWarrantyListResponse,
} from './warranties.api';
import './warranties.css';

const STAFF_WARRANTY_PERMISSIONS = ['UC33', 'UC34', 'UC35', 'UC36', 'UC37', 'UC57'];

export default function StaffWarrantyRequestsPage() {
  const session = useOutletContext<AuthSession>();
  const canAccess =
    session.sessionScope === 'FULL' &&
    session.permissions.some((perm) => STAFF_WARRANTY_PERMISSIONS.includes(perm));

  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const search = params.get('search') ?? '';
  const rawPage = params.get('page') ?? '1';
  const page = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;

  const [filterStatus, setFilterStatus] = useState(status);
  const [filterSearch, setFilterSearch] = useState(search);
  const [data, setData] = useState<StaffWarrantyListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [newFrameNumber, setNewFrameNumber] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newEvidenceUrl, setNewEvidenceUrl] = useState('');
  const [creating, setCreating] = useState(false);
  const createOp = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    if (!canAccess) {
      setLoading(false);
      setError('Tài khoản không có quyền truy cập danh sách bảo hành.');
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    setFilterStatus(status);
    setFilterSearch(search);
    listStaffWarrantyRequests(page, status, search)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((cause) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Không tải được danh sách bảo hành.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canAccess, page, status, search, reloadTick]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: Record<string, string> = { page: '1' };
    if (filterStatus) next.status = filterStatus;
    if (filterSearch.trim()) next.search = filterSearch.trim();
    setParams(next);
  }

  async function handleStaffCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.capabilities.canReceive || creating) return;

    const payload = {
      frameNumber: newFrameNumber.trim(),
      description: newDescription.trim(),
      evidenceUrl: newEvidenceUrl.trim() || undefined,
    };
    const fp = JSON.stringify(payload);
    if (createOp.current?.fingerprint !== fp) {
      createOp.current = { fingerprint: fp, key: crypto.randomUUID() };
    }

    setCreating(true);
    setError('');
    setNotice('');
    try {
      const created = await createStaffWarrantyRequest(
        payload,
        session.csrfToken,
        createOp.current.key,
      );
      setNotice(`Đã lập yêu cầu bảo hành ${created.code} cho số khung ${created.frameNumber}.`);
      setNewFrameNumber('');
      setNewDescription('');
      setNewEvidenceUrl('');
      createOp.current = null;
      setReloadTick((t) => t + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tạo yêu cầu bảo hành tại cửa hàng.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <main className="management-main">
      <div className="management-title-row">
        <div>
          <p className="eyebrow">Hậu mãi · UC33 / UC34</p>
          <h1>Tiếp nhận &amp; đánh giá bảo hành</h1>
        </div>
      </div>

      <section className="warranty-card" style={{ marginBottom: 18 }}>
        <form className="warranty-toolbar" onSubmit={applyFilters}>
          <label>
            Trạng thái
            <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
              <option value="">Tất cả trạng thái</option>
              <option value="SUBMITTED">Đã gửi yêu cầu (SUBMITTED)</option>
              <option value="RECEIVED">Đã tiếp nhận xe (RECEIVED)</option>
              <option value="ASSESSED">Đã đánh giá kỹ thuật (ASSESSED)</option>
            </select>
          </label>
          <label>
            Tìm mã WR / Số khung / SKU
            <input
              type="text"
              value={filterSearch}
              onChange={(e) => setFilterSearch(e.target.value)}
              placeholder="WR001, EBM-..."
            />
          </label>
          <button className="primary-button" type="submit">Lọc danh sách</button>
        </form>
      </section>

      {data?.capabilities.canReceive && (
        <section className="warranty-card" style={{ marginBottom: 18 }}>
          <p className="eyebrow">UC33 · Khách mang xe đến trực tiếp</p>
          <h2>Tạo yêu cầu bảo hành tại cửa hàng</h2>
          <form className="management-form" onSubmit={handleStaffCreate}>
            <label>
              Số khung xe
              <input
                type="text"
                value={newFrameNumber}
                onChange={(e) => setNewFrameNumber(e.target.value)}
                placeholder="VD: EBM-DEMO-0001"
                required
              />
            </label>
            <label>
              Mô tả tình trạng tiếp nhận (tối thiểu 5 ký tự)
              <textarea
                rows={3}
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="Ghi nhận triệu chứng kỹ thuật khách phản ánh..."
                minLength={5}
                required
              />
            </label>
            <label>
              Đường dẫn minh chứng (tùy chọn)
              <input
                type="text"
                value={newEvidenceUrl}
                onChange={(e) => setNewEvidenceUrl(e.target.value)}
                placeholder="https://... hoặc reference:..."
              />
            </label>
            <button className="primary-button" type="submit" disabled={creating}>
              {creating ? 'Đang tạo yêu cầu…' : 'Tạo phiếu yêu cầu bảo hành'}
            </button>
          </form>
        </section>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading && <p role="status">Đang tải danh sách bảo hành…</p>}

      {!loading && data && (
        <section className="warranty-card">
          <h2>Danh sách yêu cầu bảo hành ({data.total})</h2>
          {data.requests.length === 0 ? (
            <p className="warranty-note">Không có yêu cầu bảo hành nào khớp bộ lọc hiện tại.</p>
          ) : (
            <div className="warranty-table-wrap">
              <table className="management-table">
                <thead>
                  <tr>
                    <th>Mã phiếu</th>
                    <th>Số khung &amp; sản phẩm</th>
                    <th>Chính sách</th>
                    <th>Trạng thái</th>
                    <th>Kết luận UC34</th>
                    <th>Tiếp nhận</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.requests.map((row) => (
                    <tr key={row.id}>
                      <td><strong>{row.code}</strong></td>
                      <td>
                        <div>{row.frameNumber}</div>
                        <small>{row.productName} ({row.sku})</small>
                      </td>
                      <td>
                        {row.policyVersion ? `${row.policyVersion} (${row.endDate ?? '—'})` : 'Chưa có sổ'}
                      </td>
                      <td>
                        <span className="warranty-badge">
                          {warrantyRequestStatusLabels[row.status] ?? row.status}
                        </span>
                      </td>
                      <td>
                        {row.eligibilityStatus ? (
                          <span className={`warranty-badge ${row.eligibilityStatus === 'INELIGIBLE' ? 'warn' : ''}`}>
                            {eligibilityLabels[row.eligibilityStatus] ?? row.eligibilityStatus}
                          </span>
                        ) : (
                          'Chưa đánh giá'
                        )}
                      </td>
                      <td>{formatWarrantyDateTime(row.receivedAt)}</td>
                      <td>
                        <Link className="warranty-secondary-button" to={`/management/warranties/${row.id}`}>
                          Xử lý chi tiết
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
