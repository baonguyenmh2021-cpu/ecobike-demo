import { useEffect, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import {
  getActionLabel,
  getModuleLabel,
  getPermissionTitle,
  permissionSearchText,
} from './permission-labels';
import { readRbac, type RbacReview } from './rbac.api';
import './rbac.css';

function formatVietnamTimestamp(value: string): string {
  return new Intl.DateTimeFormat('vi-VN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}

export default function RbacReviewPage() {
  const session = useOutletContext<AuthSession>();
  const canRead = session.sessionScope === 'FULL' && session.permissions.includes('UC61');
  const [params, setParams] = useSearchParams();
  const roleId = params.get('role') ?? '';
  const query = params.get('q') ?? '';
  const valid =
    !Array.from(params.keys()).some(
      (k) => !['role', 'q'].includes(k) || params.getAll(k).length !== 1,
    ) &&
    (!roleId || (/^[1-9]\d{0,18}$/.test(roleId) && BigInt(roleId) <= 9223372036854775807n)) &&
    query.length <= 100 &&
    !/[\x00-\x1f\x7f]/.test(query);

  const [searchText, setSearchText] = useState(query);
  useEffect(() => setSearchText(query), [query]);

  const [data, setData] = useState<RbacReview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let live = true;
    setData(null);
    setError('');
    setLoading(true);
    if (!canRead || !valid) {
      setLoading(false);
      setError(
        canRead
          ? 'Bộ lọc phân quyền không hợp lệ.'
          : 'Bạn không có quyền xem cấu hình phân quyền.',
      );
      return;
    }
    readRbac()
      .then((result) => {
        if (live) setData(result);
      })
      .catch((cause) => {
        if (live) {
          setError(cause instanceof Error ? cause.message : 'Không tải được cấu hình phân quyền.');
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [canRead, valid, retry]);

  const selected =
    data?.roles.find((r) => (roleId ? r.id === roleId : r.code === 'ADMIN')) ??
    (!roleId ? data?.roles.find((r) => !r.isAbstract) ?? data?.roles[0] : undefined);

  const names = (ids: string[]) =>
    ids.map((id) => data?.roles.find((r) => r.id === id)?.code ?? `#${id}`).join(', ') ||
    'Không có';

  const normalizedQuery = searchText.trim().toLowerCase();
  const rows =
    selected?.effectivePermissions.flatMap((entry) => {
      const permission = data?.permissions.find((item) => item.id === entry.permissionId);
      if (!permission) return [];
      if (!normalizedQuery || permissionSearchText(permission).includes(normalizedQuery)) {
        return [{ ...permission, ...entry }];
      }
      return [];
    }) ?? [];

  function filter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (key === 'role') {
      if (searchText) next.set('q', searchText);
      else next.delete('q');
    }
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  return (
    <main className="management-main rbac-page">
      <h1>Vai trò và phân quyền</h1>
      <p>
        Tra cứu quyền trực tiếp và quyền kế thừa của từng vai trò. Mỗi tài khoản có một vai trò trực
        tiếp; vai trò kỹ thuật không được gán cho tài khoản.
      </p>
      <p className="rbac-scope">
        Thay đổi quyền cần gói đề xuất, Owner duyệt độc lập và Admin áp dụng.{' '}
        <Link to="/management/rbac-changes">Mở yêu cầu phân quyền</Link>
      </p>

      {canRead && (
        <div className="rbac-actions">
          <button
            className="primary-button"
            disabled={loading || !valid}
            onClick={() => setRetry((v) => v + 1)}
          >
            Tải lại phân quyền
          </button>
          <button
            className="primary-button"
            onClick={() => {
              setSearchText('');
              setParams({});
            }}
          >
            Xóa bộ lọc
          </button>
        </div>
      )}

      {loading && <p role="status">Đang tải cấu hình phân quyền…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {data && !loading && (
        <>
          <p>Ảnh đọc lúc {formatVietnamTimestamp(data.asOf)} · Giờ Việt Nam · Chỉ đọc</p>
          {data.diagnostics.hasCycles && (
            <p role="alert" className="form-error">
              Phát hiện chu trình kế thừa: {names(data.diagnostics.cycleRoleIds)}. Cấu hình gốc được
              giữ nguyên; cần đối soát trước khi thay đổi quyền.
            </p>
          )}
          {!data.roles.length ? (
            <p>Chưa có vai trò để tra cứu.</p>
          ) : (
            <>
              <section className="management-section">
                <h2>Chọn vai trò</h2>
                <div className="rbac-filters">
                  <label>
                    Vai trò
                    <select
                      aria-label="Vai trò"
                      value={roleId || selected?.id || ''}
                      onChange={(e) => filter('role', e.target.value)}
                    >
                      {roleId && !selected && (
                        <option value={roleId}>Không tìm thấy vai trò #{roleId}</option>
                      )}
                      {data.roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.code} — {r.name}
                          {r.isAbstract ? ' (kỹ thuật)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Tìm quyền
                    <input
                      maxLength={100}
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      onBlur={() => filter('q', searchText)}
                      placeholder="Tên tiếng Việt, mã UC, module hoặc hành động"
                    />
                  </label>
                </div>
              </section>

              {!selected ? (
                <p role="alert" className="form-error">
                  Không tìm thấy vai trò đã chọn. Hãy chọn lại hoặc xóa bộ lọc.
                </p>
              ) : (
                <section className="management-section">
                  <h2>
                    {selected.name} <span className="rbac-code">{selected.code}</span>
                  </h2>
                  <dl className="rbac-summary">
                    <div>
                      <dt>Loại vai trò</dt>
                      <dd>
                        {selected.isAbstract
                          ? 'Kỹ thuật — không gán trực tiếp'
                          : 'Nghiệp vụ — có thể gán trực tiếp'}
                      </dd>
                    </div>
                    <div>
                      <dt>Kế thừa trực tiếp từ</dt>
                      <dd>{names(selected.parentRoleIds)}</dd>
                    </div>
                    <div>
                      <dt>Tổng quyền hiệu lực</dt>
                      <dd>{selected.effectivePermissions.length}</dd>
                    </div>
                  </dl>
                  {selected.affectedByCycle && (
                    <p role="alert" className="form-error">
                      Vai trò này bị ảnh hưởng bởi chu trình kế thừa.
                    </p>
                  )}
                  <h3>Quyền hiệu lực ({rows.length} kết quả)</h3>
                  {!rows.length ? (
                    <p>Không có quyền phù hợp.</p>
                  ) : (
                    <div
                      className="management-table-scroll"
                      role="region"
                      aria-label="Quyền của vai trò"
                      tabIndex={0}
                    >
                      <table className="management-table rbac-table">
                        <thead>
                          <tr>
                            <th>Quyền</th>
                            <th>Module / Hành động</th>
                            <th>Cấp trực tiếp</th>
                            <th>Nguồn cấp quyền</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((permission) => (
                            <tr key={permission.id}>
                              <td data-label="Quyền">
                                <span className="rbac-permission-name">
                                  {getPermissionTitle(permission.code)}
                                </span>
                                <span className="rbac-code">{permission.code}</span>
                              </td>
                              <td data-label="Module / Hành động">
                                <span className="rbac-module-name">
                                  {getModuleLabel(permission.module)}
                                </span>
                                <span className="rbac-code">
                                  {getActionLabel(permission.action)} ({permission.module} /{' '}
                                  {permission.action})
                                </span>
                              </td>
                              <td data-label="Cấp trực tiếp">
                                {selected.directPermissionIds.includes(permission.id)
                                  ? 'Có'
                                  : 'Không — kế thừa'}
                              </td>
                              <td data-label="Nguồn cấp quyền">
                                {names(permission.sourceRoleIds)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
