import { useEffect, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { countOwnerAccess } from '../stock-counts/stock-count-approvals.api';
import { staffApprovalAccess } from '../users/staff-approvals.api';
import '../reporting/inventory-report.css';
import './dashboard.css';
import {
  getOwnerDashboard,
  type DashboardApprovalsKpi,
  type DashboardCashKpi,
  type DashboardInventoryKpi,
  type DashboardKpiError,
  type DashboardKpiKey,
  type DashboardRevenueKpi,
  type OwnerDashboardResponse,
} from './dashboard.api';

const timestampFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const formatMoney = (value: string) =>
  `${value.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} VND`;

const formatInteger = (value: string | number) =>
  String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

const APPROVAL_TYPE_LABELS: Record<string, string> = {
  PURCHASE_ORDER: 'Đơn đặt hàng nhập (PO)',
  STOCK_COUNT: 'Phiếu kiểm kê kho',
  DISCOUNT_EXCEPTION: 'Ngoại lệ giảm giá vượt mức',
  RETURN_STANDARD: 'Đổi trả thông thường',
  RETURN_EXCEPTION: 'Ngoại lệ đổi trả',
  WARRANTY_EXCEPTION: 'Ngoại lệ bảo hành',
  PRODUCT_ACTIVATION: 'Kích hoạt sản phẩm mới',
  PRODUCT_PRICE_CHANGE: 'Đề xuất đổi giá bán',
  PRODUCT_WARRANTY_CHANGE: 'Đề xuất đổi chính sách bảo hành',
  PRICE_CHANGE: 'Đề xuất đổi giá',
  STAFF_ACCOUNT_CREATE: 'Đề xuất tài khoản Owner/Admin',
  RBAC_CHANGE: 'Đề xuất thay đổi phân quyền',
};

const KIND_LABELS: Record<string, string> = {
  VEHICLE: 'Xe điện / xe đạp',
  ACCESSORY: 'Phụ tùng & linh kiện',
};

function isErrorKpi(
  value:
    | DashboardRevenueKpi
    | DashboardCashKpi
    | DashboardInventoryKpi
    | DashboardApprovalsKpi
    | DashboardKpiError
    | undefined,
): value is DashboardKpiError {
  return value?.status === 'ERROR';
}

function approvalRouteFor(
  type: string,
  permissions: string[],
  flags: { countOwner: boolean; staffOwner: boolean },
): string | null {
  switch (type) {
    case 'PRODUCT_ACTIVATION':
    case 'PRODUCT_PRICE_CHANGE':
    case 'PRODUCT_WARRANTY_CHANGE':
    case 'PRICE_CHANGE':
      return permissions.includes('UC55') ? '/management/pricing' : null;
    case 'DISCOUNT_EXCEPTION':
      return permissions.includes('UC56') ? '/management/discount-exceptions' : null;
    case 'RETURN_EXCEPTION':
    case 'WARRANTY_EXCEPTION':
      return permissions.includes('UC57') ? '/management/after-sales-exceptions' : null;
    case 'PURCHASE_ORDER':
      if (permissions.includes('UC58')) return '/management/large-purchase-approvals';
      if (permissions.includes('UC50')) return '/management/purchase-approvals';
      return null;
    case 'RETURN_STANDARD':
      return permissions.includes('UC51') ? '/management/returns' : null;
    case 'STOCK_COUNT':
      return flags.countOwner ? '/management/stock-count-approvals' : null;
    case 'STAFF_ACCOUNT_CREATE':
      return flags.staffOwner || permissions.includes('UC60')
        ? '/management/staff-account-requests'
        : null;
    case 'RBAC_CHANGE':
      return permissions.includes('UC61') ? '/management/rbac-changes' : null;
    default:
      return null;
  }
}

export default function OwnerDashboardPage() {
  const session = useOutletContext<AuthSession | undefined>();
  const permissions = session?.permissions ?? [];
  const [params, setParams] = useSearchParams();
  const query = params.toString();

  const [from, setFrom] = useState(params.get('from') ?? '');
  const [to, setTo] = useState(params.get('to') ?? '');
  const [channel, setChannel] = useState(params.get('channel') ?? 'ALL');

  const [data, setData] = useState<OwnerDashboardResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadCount, setReloadCount] = useState(0);
  const [retryingKpis, setRetryingKpis] = useState<Record<DashboardKpiKey, boolean>>({
    revenue: false,
    cash: false,
    inventory: false,
    approvals: false,
  });
  const [ownerFlags, setOwnerFlags] = useState({ countOwner: false, staffOwner: false });

  useEffect(() => {
    setFrom(params.get('from') ?? '');
    setTo(params.get('to') ?? '');
    setChannel(params.get('channel') ?? 'ALL');
  }, [query]);

  useEffect(() => {
    let active = true;
    if (session?.sessionScope !== 'FULL') {
      setOwnerFlags({ countOwner: false, staffOwner: false });
      return () => {
        active = false;
      };
    }

    Promise.all([
      countOwnerAccess().catch(() => ({ canDecide: false })),
      staffApprovalAccess().catch(() => ({ canDecide: false })),
    ]).then(([countAccess, staffAccess]) => {
      if (!active) return;
      setOwnerFlags({
        countOwner: Boolean(countAccess.canDecide),
        staffOwner: Boolean(staffAccess.canDecide),
      });
    });

    return () => {
      active = false;
    };
  }, [session?.sessionScope, session?.user.id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setData(null);

    getOwnerDashboard({
      from: params.get('from') ?? undefined,
      to: params.get('to') ?? undefined,
      channel: params.get('channel') ?? undefined,
    })
      .then((response) => {
        if (!active) return;
        setData(response);
        setFrom(response.from);
        setTo(response.to);
        setChannel(response.channel);
      })
      .catch((cause) => {
        if (!active) return;
        setError(
          cause instanceof Error ? cause.message : 'Không thể tải dashboard tổng quan.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, reloadCount]);

  async function retrySingleKpi(kpi: DashboardKpiKey) {
    if (!data || retryingKpis[kpi]) return;
    setRetryingKpis((prev) => ({ ...prev, [kpi]: true }));

    try {
      const partial = await getOwnerDashboard({
        from: data.from,
        to: data.to,
        channel: data.channel,
        kpis: [kpi],
      });
      setData((current) =>
        current
          ? {
              ...current,
              asOf: partial.asOf,
              kpis: {
                ...current.kpis,
                [kpi]: partial.kpis[kpi],
              },
            }
          : current,
      );
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : 'Không thể tải lại chỉ số này.';
      setData((current) =>
        current
          ? {
              ...current,
              kpis: {
                ...current.kpis,
                [kpi]: { status: 'ERROR', message },
              },
            }
          : current,
      );
    } finally {
      setRetryingKpis((prev) => ({ ...prev, [kpi]: false }));
    }
  }

  function handleFilterSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams({ channel });
    if (from) next.set('from', from);
    if (to) next.set('to', to);
    if (next.toString() === query) {
      setReloadCount((value) => value + 1);
    } else {
      setParams(next);
    }
  }

  const revenueKpi = data?.kpis.revenue;
  const cashKpi = data?.kpis.cash;
  const inventoryKpi = data?.kpis.inventory;
  const approvalsKpi = data?.kpis.approvals;

  return (
    <main className="management-main">
      <h1>Dashboard tổng quan Owner</h1>
      <p>
        Tổng hợp điều hành chỉ đọc (UC54). Mỗi chỉ số công bố rõ kỳ hoặc thời điểm chốt,
        nguồn dữ liệu và chỉ liên kết sang màn hình bạn có quyền truy cập.
      </p>

      <section className="management-section" aria-label="Bộ lọc dashboard">
        <h2>Kỳ &amp; kênh tổng hợp</h2>
        <form
          className="reconciliation-filters inventory-report-filters"
          onSubmit={handleFilterSubmit}
        >
          <label>
            Từ ngày
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label>
            Đến ngày (không gồm)
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <label>
            Kênh bán
            <select
              value={channel}
              onChange={(event) => setChannel(event.target.value)}
            >
              <option value="ALL">Tất cả</option>
              <option value="ONLINE">Online</option>
              <option value="POS">Tại quầy</option>
            </select>
          </label>
          <button type="submit" className="primary-button">
            Tải dashboard
          </button>
          <button type="button" onClick={() => setReloadCount((value) => value + 1)}>
            Tải lại
          </button>
        </form>
        <p className="dashboard-note">
          Kỳ [từ ngày, đến ngày) theo giờ Việt Nam áp dụng cho Doanh thu và Tiền thu đơn
          hàng. Tồn khả dụng và Yêu cầu chờ duyệt phản ánh trạng thái hiện tại toàn cửa hàng.
        </p>
      </section>

      {loading && <p role="status">Đang tổng hợp dashboard…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {data && (
        <>
          <div className="dashboard-meta">
            <span>Snapshot: {timestampFormatter.format(new Date(data.asOf))}</span>
            <span>
              Kỳ lọc: {data.from} đến trước {data.to}
            </span>
            <span>Kênh: {data.channel}</span>
          </div>

          <div className="dashboard-grid">
            {revenueKpi && (
              <article className="dashboard-card" aria-labelledby="kpi-revenue-heading">
                <div className="dashboard-card-head">
                  <div>
                    <h2 id="kpi-revenue-heading">Doanh thu hoàn tất</h2>
                    <p className="dashboard-kicker">
                      Kỳ: {data.from} → &lt; {data.to} ({data.channel}) · Nguồn: orders,
                      order_items, return_requests
                    </p>
                  </div>
                </div>

                {isErrorKpi(revenueKpi) ? (
                  <p role="alert" className="form-error">
                    {revenueKpi.message}
                  </p>
                ) : (
                  <>
                    <p className="dashboard-primary-metric">
                      {formatMoney(revenueKpi.total.net)}
                    </p>
                    <dl className="dashboard-facts">
                      <div>
                        <dt>Bán hoàn tất ({revenueKpi.total.delivered} đơn)</dt>
                        <dd>{formatMoney(revenueKpi.total.sales)}</dd>
                      </div>
                      <div>
                        <dt>Giảm trả thương mại</dt>
                        <dd>{formatMoney(revenueKpi.total.returns)}</dd>
                      </div>
                    </dl>
                    {!revenueKpi.complete && (
                      <p className="dashboard-warning">
                        Nguồn doanh thu chưa đủ điều kiện chốt (thiếu mốc giao/trả:{' '}
                        {revenueKpi.timing.sales} bán / {revenueKpi.timing.returns} trả ·
                        lệch đối chiếu view: {revenueKpi.mismatchedSales}).
                      </p>
                    )}
                    <ul className="dashboard-list">
                      {revenueKpi.channels.map((item) => (
                        <li key={item.channel}>
                          <span className="dashboard-list-title">{item.channel}</span>
                          <span className="dashboard-list-meta">
                            <span>Thuần {formatMoney(item.net)}</span>
                            <span>({item.delivered} đơn giao)</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                <div className="dashboard-card-actions">
                  <button
                    type="button"
                    className="dashboard-secondary-btn"
                    disabled={retryingKpis.revenue}
                    onClick={() => retrySingleKpi('revenue')}
                  >
                    {retryingKpis.revenue ? 'Đang tải lại…' : 'Thử lại KPI doanh thu'}
                  </button>
                  {permissions.includes('UC52') && (
                    <Link
                      className="dashboard-link"
                      to={`/management/revenue-report?from=${data.from}&to=${data.to}&channel=${data.channel}`}
                    >
                      Mở báo cáo doanh thu
                    </Link>
                  )}
                  {permissions.includes('UC44') && (
                    <Link
                      className="dashboard-link"
                      to={`/management/finance-report?from=${data.from}&to=${data.to}&channel=${data.channel}`}
                    >
                      Mở báo cáo tài chính
                    </Link>
                  )}
                  {permissions.includes('UC59') && (
                    <Link
                      className="dashboard-link"
                      to={`/management/reports/profit?from=${data.from}&to=${data.to}&channel=${data.channel}`}
                    >
                      Mở báo cáo lợi nhuận
                    </Link>
                  )}
                </div>
              </article>
            )}

            {cashKpi && (
              <article className="dashboard-card" aria-labelledby="kpi-cash-heading">
                <div className="dashboard-card-head">
                  <div>
                    <h2 id="kpi-cash-heading">Tiền thu từ đơn hàng</h2>
                    <p className="dashboard-kicker">
                      Kỳ: {data.from} → &lt; {data.to} ({data.channel}) · Nguồn:
                      cash_transactions, payments, refunds
                    </p>
                  </div>
                </div>

                {isErrorKpi(cashKpi) ? (
                  <p role="alert" className="form-error">
                    {cashKpi.message}
                  </p>
                ) : (
                  <>
                    <p className="dashboard-primary-metric">
                      {formatMoney(cashKpi.total.net)}
                    </p>
                    <dl className="dashboard-facts">
                      <div>
                        <dt>Đã thu (POSTED IN)</dt>
                        <dd>{formatMoney(cashKpi.total.collected)}</dd>
                      </div>
                      <div>
                        <dt>Đã hoàn (POSTED OUT)</dt>
                        <dd>{formatMoney(cashKpi.total.refunded)}</dd>
                      </div>
                    </dl>
                    {!cashKpi.complete && (
                      <p className="dashboard-warning">
                        Đối soát thu/hoàn đơn hàng còn mục chưa khớp:{' '}
                        {cashKpi.unposted.payments} khoản thu / {cashKpi.unposted.refunds}{' '}
                        khoản hoàn thiếu bút toán · {cashKpi.unposted.orphans} bút toán
                        lạc nguồn.
                      </p>
                    )}
                    <ul className="dashboard-list">
                      {cashKpi.channels.map((item) => (
                        <li key={item.channel}>
                          <span className="dashboard-list-title">{item.channel}</span>
                          <span className="dashboard-list-meta">
                            <span>Thu {formatMoney(item.collected)}</span>
                            <span>Hoàn {formatMoney(item.refunded)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                <div className="dashboard-card-actions">
                  <button
                    type="button"
                    className="dashboard-secondary-btn"
                    disabled={retryingKpis.cash}
                    onClick={() => retrySingleKpi('cash')}
                  >
                    {retryingKpis.cash ? 'Đang tải lại…' : 'Thử lại KPI tiền thu'}
                  </button>
                  {permissions.includes('UC52') && (
                    <Link
                      className="dashboard-link"
                      to={`/management/revenue-report?from=${data.from}&to=${data.to}&channel=${data.channel}`}
                    >
                      Đối chiếu thu / hoàn
                    </Link>
                  )}
                </div>
              </article>
            )}

            {inventoryKpi && (
              <article
                className="dashboard-card"
                aria-labelledby="kpi-inventory-heading"
              >
                <div className="dashboard-card-head">
                  <div>
                    <h2 id="kpi-inventory-heading">Tồn khả dụng hiện tại</h2>
                    <p className="dashboard-kicker">
                      Thời điểm chốt hiện tại · Toàn cửa hàng (không lọc theo kỳ/kênh) ·
                      Nguồn: inventories, products
                    </p>
                  </div>
                </div>

                {isErrorKpi(inventoryKpi) ? (
                  <p role="alert" className="form-error">
                    {inventoryKpi.message}
                  </p>
                ) : (
                  <>
                    <p className="dashboard-primary-metric">
                      {formatInteger(inventoryKpi.total.available)} sản phẩm khả dụng
                    </p>
                    <dl className="dashboard-facts">
                      <div>
                        <dt>SKU đang kinh doanh (ACTIVE)</dt>
                        <dd>{formatInteger(inventoryKpi.total.skus)}</dd>
                      </div>
                      <div>
                        <dt>SKU dưới mức tối thiểu</dt>
                        <dd>{formatInteger(inventoryKpi.total.lowSkus)}</dd>
                      </div>
                    </dl>
                    {!inventoryKpi.complete && (
                      <p className="dashboard-warning">
                        Có {inventoryKpi.missingInventorySkus} SKU đang ACTIVE chưa có
                        bản ghi tồn kho trong inventories.
                      </p>
                    )}
                    {inventoryKpi.kinds.length === 0 ? (
                      <p className="dashboard-note">
                        Chưa có bản ghi tồn kho nào cho sản phẩm đang ACTIVE.
                      </p>
                    ) : (
                      <ul className="dashboard-list">
                        {inventoryKpi.kinds.map((item) => (
                          <li key={item.kind}>
                            <span className="dashboard-list-title">
                              {KIND_LABELS[item.kind] ?? item.kind} ({item.skus} SKU)
                            </span>
                            <span className="dashboard-list-meta">
                              <span>Khả dụng {formatInteger(item.available)}</span>
                              <span>Đang giữ {formatInteger(item.reserved)}</span>
                              <span>Cách ly {formatInteger(item.quarantine)}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}

                <div className="dashboard-card-actions">
                  <button
                    type="button"
                    className="dashboard-secondary-btn"
                    disabled={retryingKpis.inventory}
                    onClick={() => retrySingleKpi('inventory')}
                  >
                    {retryingKpis.inventory
                      ? 'Đang tải lại…'
                      : 'Thử lại KPI tồn khả dụng'}
                  </button>
                  {permissions.includes('UC53') && (
                    <Link className="dashboard-link" to="/management/inventory-report">
                      Mở báo cáo tồn kho
                    </Link>
                  )}
                </div>
              </article>
            )}

            {approvalsKpi && (
              <article
                className="dashboard-card"
                aria-labelledby="kpi-approvals-heading"
              >
                <div className="dashboard-card-head">
                  <div>
                    <h2 id="kpi-approvals-heading">Yêu cầu chờ duyệt</h2>
                    <p className="dashboard-kicker">
                      Thời điểm chốt hiện tại · Toàn cửa hàng (không lọc theo kỳ/kênh) ·
                      Nguồn: approval_requests
                    </p>
                  </div>
                </div>

                {isErrorKpi(approvalsKpi) ? (
                  <p role="alert" className="form-error">
                    {approvalsKpi.message}
                  </p>
                ) : (
                  <>
                    <p className="dashboard-primary-metric">
                      {formatInteger(approvalsKpi.total.pending)} yêu cầu chờ xử lý
                    </p>
                    <dl className="dashboard-facts">
                      <div>
                        <dt>Tổng đang chờ duyệt</dt>
                        <dd>{formatInteger(approvalsKpi.total.pending)}</dd>
                      </div>
                      <div>
                        <dt>Đã quá hạn hiệu lực</dt>
                        <dd>{formatInteger(approvalsKpi.total.expired)}</dd>
                      </div>
                    </dl>
                    {approvalsKpi.types.length === 0 ? (
                      <p className="dashboard-note">
                        Không có yêu cầu nào đang chờ duyệt.
                      </p>
                    ) : (
                      <ul className="dashboard-list">
                        {approvalsKpi.types.map((item) => {
                          const target = approvalRouteFor(
                            item.type,
                            permissions,
                            ownerFlags,
                          );
                          const label = APPROVAL_TYPE_LABELS[item.type] ?? item.type;
                          return (
                            <li key={item.type}>
                              <span className="dashboard-list-title">
                                {target ? (
                                  <Link className="dashboard-link" to={target}>
                                    {label}
                                  </Link>
                                ) : (
                                  label
                                )}
                              </span>
                              <span className="dashboard-list-meta">
                                <span>{item.pending} chờ</span>
                                {item.expired > 0 && <span>({item.expired} quá hạn)</span>}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </>
                )}

                <div className="dashboard-card-actions">
                  <button
                    type="button"
                    className="dashboard-secondary-btn"
                    disabled={retryingKpis.approvals}
                    onClick={() => retrySingleKpi('approvals')}
                  >
                    {retryingKpis.approvals
                      ? 'Đang tải lại…'
                      : 'Thử lại KPI chờ duyệt'}
                  </button>
                </div>
              </article>
            )}
          </div>

          <p className="dashboard-note">
            Dashboard quản trị nội bộ (chỉ đọc), không tự động sửa số liệu khi đọc.
          </p>
        </>
      )}
    </main>
  );
}
