import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatPermissionLabel } from './permission-labels';
import { readRbac, type RbacReview } from './rbac.api';
import { rbacRequests, rbacWrite, type RequestList, type RbacRequest } from './rbac-changes.api';
import './rbac.css';

const statusName: Record<string, string> = {
  SUBMITTED: 'Chờ Owner duyệt',
  APPROVED: 'Chờ Admin áp dụng',
  REJECTED: 'Đã từ chối',
  APPLIED: 'Đã áp dụng',
};

export default function RbacChangesPage() {
  const session = useOutletContext<AuthSession>();
  const canRead = session.sessionScope === 'FULL' && session.permissions.includes('UC61');
  const [params, setParams] = useSearchParams();
  const id = params.get('request') ?? '';
  const pageText = params.get('page') ?? '1';
  const valid =
    !Array.from(params.keys()).some(
      (k) => !['request', 'page'].includes(k) || params.getAll(k).length !== 1,
    ) &&
    /^[1-9]\d{0,5}$/.test(pageText) &&
    (!id || (/^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n));

  const [data, setData] = useState<RequestList | null>(null);
  const [detail, setDetail] = useState<RbacRequest | null>(null);
  const [graph, setGraph] = useState<RbacReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [needsLogin, setNeedsLogin] = useState(false);

  const [roleId, setRoleId] = useState('');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [parents, setParents] = useState<string[]>([]);
  const [proposalReason, setProposalReason] = useState('');
  const [decisionReason, setDecisionReason] = useState('');
  const intent = useRef<{ signature: string; key: string } | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    setDetail(null);
    setData(null);
    setGraph(null);
    setRoleId('');
    setPermissions([]);
    setParents([]);
    setDecisionReason('');

    if (!canRead || !valid || needsLogin) {
      setLoading(false);
      if (!needsLogin) {
        setError(
          canRead
            ? 'Bộ lọc yêu cầu không hợp lệ.'
            : 'Bạn chưa có quyền quản lý phân quyền.',
        );
      }
      return;
    }

    (async () => {
      const result = await rbacRequests(Number(pageText));
      const selected = id ? (await rbacRequests(1, id)).rows[0] : null;
      const config = result.actorRole === 'ADMIN' ? await readRbac() : null;
      if (live) {
        setData(result);
        setDetail(selected ?? null);
        setGraph(config);
      }
    })()
      .catch((cause) => {
        if (live) {
          setError(cause instanceof Error ? cause.message : 'Không tải được yêu cầu.');
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });

    return () => {
      live = false;
    };
  }, [canRead, valid, id, pageText, reload, needsLogin]);

  function chooseRole(value: string) {
    setRoleId(value);
    const role = graph?.roles.find((r) => r.id === value);
    setPermissions(role?.directPermissionIds ?? []);
    setParents(role?.parentRoleIds ?? []);
    setSuccess('');
  }

  async function write(endpoint: string, body: unknown) {
    const signature = JSON.stringify({ endpoint, body });
    if (intent.current?.signature !== signature) {
      intent.current = { signature, key: crypto.randomUUID() };
    }
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const result = await rbacWrite(endpoint, body, session.csrfToken, intent.current.key);
      intent.current = null;
      setSuccess(`Yêu cầu #${result.id}: ${statusName[result.status] ?? result.status}.`);
      setDecisionReason('');
      if (result.reauthenticationRequired) {
        setNeedsLogin(true);
      } else {
        setParams({ request: result.id });
        setReload((v) => v + 1);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thực hiện được thao tác.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!graph || !roleId) return;
    void write('/admin/rbac/requests', {
      roleId,
      expectedRevision: graph.revision,
      permissionIds: permissions,
      parentRoleIds: parents,
      reason: proposalReason.trim(),
    });
  }

  function decision(value: 'APPROVED' | 'REJECTED') {
    if (!detail?.package) return;
    void write(`/approvals/${detail.id}/decision`, {
      expectedVersion: detail.version,
      expectedRevision: detail.package.sourceRevision,
      decision: value,
      reason: decisionReason.trim(),
    });
  }

  function apply() {
    if (!detail?.package) return;
    void write('/admin/rbac/apply', {
      requestId: detail.id,
      expectedVersion: detail.version,
      expectedRevision: detail.package.sourceRevision,
      reason: decisionReason.trim(),
    });
  }

  const pack = detail?.package;
  const permissionNames = (ids: string[]) =>
    ids
      .map((permId) => {
        const found = pack?.permissionLabels.find((p) => p.id === permId);
        return found ? formatPermissionLabel(found.code, found.id) : `#${permId}`;
      })
      .join(', ') || 'Không có';

  const parentNames = (ids: string[]) =>
    ids.map((parentId) => pack?.parentLabels.find((p) => p.id === parentId)?.code ?? `#${parentId}`).join(', ') ||
    'Không có';

  const selectedPermissionsText =
    graph?.permissions
      .filter((p) => permissions.includes(p.id))
      .map((p) => formatPermissionLabel(p.code, p.id))
      .join(', ') || 'Không có';

  return (
    <main className="management-main rbac-page">
      <h1>Thay đổi phân quyền</h1>
      <p>
        Quản trị viên trình gói cấu hình. Chủ cửa hàng được cấp quyền sẽ duyệt độc lập. Quản trị viên áp dụng đúng gói đã
        duyệt và thu hồi các phiên bị ảnh hưởng.
      </p>

      {canRead && !needsLogin && (
        <div className="rbac-actions">
          <button
            className="primary-button"
            disabled={loading || busy}
            onClick={() => setReload((v) => v + 1)}
          >
            Tải lại yêu cầu
          </button>
          <button className="primary-button" disabled={busy} onClick={() => setParams({})}>
            Xóa bộ lọc
          </button>
          {data?.actorRole === 'ADMIN' && (
            <Link to="/management/rbac">Tra cứu cấu hình hiện tại</Link>
          )}
        </div>
      )}

      {(loading || success) && (
        <p role="status">{loading ? 'Đang tải yêu cầu phân quyền…' : success}</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {needsLogin && (
        <p>
          Phiên của bạn đã được thu hồi do thay đổi quyền.{' '}
          <Link to="/login">Đăng nhập lại</Link>
        </p>
      )}

      {data && !loading && !needsLogin && (
        <>
          {graph && !id && (
            <section className="management-section">
              <h2>Đề xuất cấu hình vai trò</h2>
              <p>
                Thay thế toàn bộ quyền trực tiếp và cha kế thừa của vai trò đã chọn. Quyền kế thừa
                vẫn được tính theo quan hệ kế thừa; không tự tăng quyền hoặc thay vai trò trực tiếp
                của tài khoản.
              </p>
              <form onSubmit={submit}>
                <fieldset disabled={busy}>
                  <legend>Gói đề xuất</legend>
                  <div className="rbac-filters">
                    <label>
                      Vai trò cần đổi
                      <select
                        aria-label="Vai trò cần đổi"
                        required
                        value={roleId}
                        onChange={(e) => chooseRole(e.target.value)}
                      >
                        <option value="">Chọn vai trò</option>
                        {graph.roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.code}
                            {r.name !== r.code ? ` — ${r.name}` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Cha kế thừa
                      <select
                        aria-label="Cha kế thừa"
                        multiple
                        size={5}
                        value={parents}
                        onChange={(e) =>
                          setParents(Array.from(e.target.selectedOptions, (o) => o.value))
                        }
                      >
                        {graph.roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.code}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Quyền trực tiếp
                      <select
                        aria-label="Quyền trực tiếp"
                        multiple
                        size={8}
                        value={permissions}
                        onChange={(e) =>
                          setPermissions(Array.from(e.target.selectedOptions, (o) => o.value))
                        }
                      >
                        {graph.permissions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {formatPermissionLabel(p.code)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Lý do đề xuất
                      <textarea
                        required
                        minLength={5}
                        maxLength={500}
                        value={proposalReason}
                        onChange={(e) => setProposalReason(e.target.value)}
                      />
                    </label>
                  </div>
                  <p className="rbac-selection">
                    Quyền trực tiếp đã chọn: {selectedPermissionsText}
                  </p>
                  <p>
                    Giữ Ctrl hoặc Command để chọn nhiều mục; bàn phím hỗ trợ Shift và phím mũi tên.
                    Gói gắn với phiên bản cấu hình lúc tải, cần tải lại nếu nguồn thay đổi.
                  </p>
                  <button className="primary-button" disabled={!roleId}>
                    Trình Owner duyệt
                  </button>
                </fieldset>
              </form>
            </section>
          )}

          {!id && (
            <section className="management-section">
              <h2>Danh sách yêu cầu</h2>
              {!data.rows.length ? (
                <p>Chưa có yêu cầu phân quyền.</p>
              ) : (
                <div
                  className="management-table-scroll"
                  role="region"
                  aria-label="Yêu cầu phân quyền"
                  tabIndex={0}
                >
                  <table className="management-table rbac-table">
                    <thead>
                      <tr>
                        <th>Yêu cầu</th>
                        <th>Vai trò</th>
                        <th>Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((r) => (
                        <tr key={r.id}>
                          <td data-label="Yêu cầu">
                            <button
                              className="primary-button"
                              disabled={busy}
                              onClick={() => {
                                setParams({ request: r.id, page: pageText });
                                setDecisionReason('');
                                setSuccess('');
                              }}
                            >
                              Yêu cầu #{r.id}
                            </button>
                          </td>
                          <td data-label="Vai trò">
                            {r.package?.target.code ?? 'Bằng chứng chưa hợp lệ'}
                          </td>
                          <td data-label="Trạng thái">{statusName[r.status] ?? r.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <nav className="management-pagination" aria-label="Phân trang yêu cầu">
                <button
                  disabled={busy || data.page <= 1}
                  onClick={() => setParams({ page: String(data.page - 1) })}
                >
                  Trang trước
                </button>
                <span>
                  Trang {data.page} · {data.total} yêu cầu
                </span>
                <button
                  disabled={busy || data.page * data.pageSize >= data.total}
                  onClick={() => setParams({ page: String(data.page + 1) })}
                >
                  Trang sau
                </button>
              </nav>
            </section>
          )}

          {id && (
            <p>
              <Link to="/management/rbac-changes">Danh sách yêu cầu / tạo đề xuất mới</Link>
            </p>
          )}

          {detail && (
            <section className="management-section">
              <h2>Yêu cầu #{detail.id}</h2>
              <p>
                {statusName[detail.status] ?? detail.status} · Phiên bản {detail.version} · Người
                đề xuất ID {detail.requestedBy}
                {detail.approverId ? ` · Người duyệt ID ${detail.approverId}` : ''}
              </p>
              {!detail.proofValid || !pack ? (
                <p role="alert" className="form-error">
                  Bằng chứng gốc chưa hợp lệ; không được duyệt hoặc áp dụng.
                </p>
              ) : (
                <>
                  <h3>{pack.target.code}</h3>
                  {!!pack.supersedes?.length && (
                    <p>
                      Gói trình lại sau các duyệt đã lỗi thời:{' '}
                      {pack.supersedes.map((supId) => `#${supId}`).join(', ')}. Quyết định gốc được
                      giữ nguyên.
                    </p>
                  )}
                  <p>Lý do gốc: {pack.reason}</p>
                  <dl className="rbac-summary">
                    <div>
                      <dt>Quyền trước</dt>
                      <dd>{permissionNames(pack.before.permissionIds)}</dd>
                    </div>
                    <div>
                      <dt>Quyền đề xuất</dt>
                      <dd>{permissionNames(pack.permissionIds)}</dd>
                    </div>
                    <div>
                      <dt>Cha trước</dt>
                      <dd>{parentNames(pack.before.parentRoleIds)}</dd>
                    </div>
                    <div>
                      <dt>Cha đề xuất</dt>
                      <dd>{parentNames(pack.parentRoleIds)}</dd>
                    </div>
                  </dl>
                  {(!detail.sourceCurrent || detail.expired) &&
                    ['SUBMITTED', 'APPROVED'].includes(detail.status) && (
                      <p role="alert" className="form-error">
                        Nguồn đã thay đổi hoặc yêu cầu hết hạn. Không được duyệt đạt/áp dụng; Owner
                        có thể từ chối để trình lại.
                      </p>
                    )}
                  {(detail.canDecide || detail.canApply) && (
                    <fieldset disabled={busy}>
                      <legend>Quyết định độc lập / áp dụng</legend>
                      <label className="rbac-reason">
                        Lý do xử lý
                        <textarea
                          minLength={5}
                          maxLength={500}
                          value={decisionReason}
                          onChange={(e) => setDecisionReason(e.target.value)}
                        />
                      </label>
                      <div className="rbac-actions">
                        {detail.canDecide && (
                          <>
                            <button
                              className="primary-button"
                              disabled={
                                decisionReason.trim().length < 5 ||
                                !detail.sourceCurrent ||
                                detail.expired
                              }
                              onClick={() => decision('APPROVED')}
                            >
                              Owner duyệt
                            </button>
                            <button
                              className="primary-button"
                              disabled={decisionReason.trim().length < 5}
                              onClick={() => decision('REJECTED')}
                            >
                              Từ chối
                            </button>
                          </>
                        )}
                        {detail.canApply && (
                          <button
                            className="primary-button"
                            disabled={decisionReason.trim().length < 5}
                            onClick={apply}
                          >
                            Áp dụng gói đã duyệt
                          </button>
                        )}
                      </div>
                    </fieldset>
                  )}
                </>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
