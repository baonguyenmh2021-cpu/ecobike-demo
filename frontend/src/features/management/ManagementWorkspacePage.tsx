import { Link, useOutletContext } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { useManagementCapabilities } from './management-capabilities';
import {
  EMPTY_STAFF_CAPABILITIES,
  getServerCapabilityLabels,
  getVisibleManagementGroups,
  hasCustomerPortalPermissions,
  type StaffCapabilities,
} from './management-navigation';

export interface WorkspaceOutletInfo {
  capabilities: StaffCapabilities;
}

function formatTaskActionLabel(label: string): string {
  const words = label.split(' ').map((word) => {
    if (/^(POS|QC|SKU|RBAC|Owner)$/.test(word) || /\(POS\)$/.test(word)) {
      return word;
    }
    return word.charAt(0).toLowerCase() + word.slice(1);
  });
  return `Mở ${words.join(' ')} →`;
}

export default function ManagementWorkspacePage({
  capabilities,
}: {
  capabilities?: StaffCapabilities;
}) {
  const session = useOutletContext<AuthSession>();
  const contextCaps = useManagementCapabilities(EMPTY_STAFF_CAPABILITIES);
  const resolvedCaps = capabilities ?? contextCaps;
  const groups = getVisibleManagementGroups(session, resolvedCaps);
  const capabilityLabels = getServerCapabilityLabels(session, resolvedCaps);
  const hasCustomer = hasCustomerPortalPermissions(session);

  const serverRoleEvidence = session.user.roleName
    ? `${session.user.roleName}${session.user.roleCode ? ` (${session.user.roleCode})` : ''}`
    : session.user.roleCode ?? 'Tài khoản nội bộ';

  return (
    <main className="management-main">
      <div className="management-title-row">
        <div>
          <p className="eyebrow">Cổng vận hành nội bộ</p>
          <h1>Khu vực làm việc</h1>
          <p>
            Chọn nhóm nghiệp vụ và chức năng được cấp quyền cho tài khoản{' '}
            <strong>@{session.user.username}</strong> ({serverRoleEvidence}).
          </p>
        </div>
        <div className="management-count">
          {groups.reduce((total, group) => total + group.items.length, 0)} chức năng được cấp
        </div>
      </div>

      {capabilityLabels.length > 0 && (
        <section className="management-section management-scope-bar" aria-label="Chức năng được cấp quyền">
          <ul className="management-chip-list">
            {capabilityLabels.map((label) => (
              <li key={label} className="management-chip">
                {label}
              </li>
            ))}
          </ul>
          <div className="management-scope-actions">
            <Link className="management-inline-link" to="/account">
              Tài khoản nhân viên
            </Link>
            {hasCustomer && (
              <Link className="management-inline-link" to="/account/orders">
                Đơn mua cá nhân
              </Link>
            )}
            <Link className="management-inline-link" to="/">
              Cửa hàng ↗
            </Link>
          </div>
        </section>
      )}

      <div className="management-workspace-groups">
        {groups.map((group) => (
          <section
            key={group.meta.id}
            className="management-section"
            aria-labelledby={`group-${group.meta.id}-title`}
          >
            <div className="management-section-head">
              <div>
                <h2 id={`group-${group.meta.id}-title`}>{group.meta.title}</h2>
                <p style={{ margin: 0, color: '#56685c' }}>{group.meta.summary}</p>
              </div>
              <span className="management-tag">{group.items.length} mục</span>
            </div>

            <div className="management-task-cards">
              {group.items.map((item) => (
                <article key={item.id} className="management-task-card">
                  <h3>{item.label}</h3>
                  <p>{item.description}</p>
                  <Link className="management-task-link" to={item.to}>
                    {formatTaskActionLabel(item.label)}
                  </Link>
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
