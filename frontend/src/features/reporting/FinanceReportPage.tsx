import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { requestJson } from '../../services/http-client';
import type { ExpensePeriodProjection } from '../expenses/expenses.api';
import FinanceExport from './FinanceExport';
import './inventory-report.css';
import type { RevenueReport } from './RevenueReportPage';

export interface FinanceReport {
  at: string;
  from: string;
  to: string;
  channel: string;
  page: number;
  cashPage: number;
  costPage: number;
  expensePage?: number;
  revenue: RevenueReport;
  costs: { channel: string; sold: string; reversed: string; net: string; issues: number }[];
  costTotal: number;
  costEntries: { type: string; id: string; code: string; at: string; amount: string | null; valid: boolean }[];
  cash: {
    inflow: string;
    outflow: string;
    net: string;
    issues: number;
    unallocated: number;
    total: number;
    complete: boolean;
    entries: {
      id: string;
      direction: string;
      amount: string;
      at: string;
      account: string;
      source: string;
      sourceId: string;
      reversalOfId: string | null;
    }[];
  };
  viewDiagnostics: { mismatchedSales: number };
  debts: {
    basis: 'CURRENT_BALANCE';
    asOf: string;
    scope: 'STORE';
    rows: { party: string; count: number; total: string; paid: string; outstanding: string; issues: number }[];
  };
  expenses:
    | ExpensePeriodProjection
    | {
        storageReady?: boolean;
        status: string;
        amount: string | null;
        onlineAmount?: string | null;
        posAmount?: string | null;
        unallocatedAmount?: string | null;
        hasUnallocated?: boolean;
        totalAllocations?: number;
        entries?: ExpensePeriodProjection['entries'];
      };
  operatingProfit: { status: string; amount: string | null };
  complete: boolean;
}

const date = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const money = (v: string | null | undefined) =>
  v === null || v === undefined
    ? 'Chưa xác định'
    : `${v.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} VND`;

function Pager({
  label,
  page,
  total,
  change,
}: {
  label: string;
  page: number;
  total: number;
  change: (p: number) => void;
}) {
  return (
    <nav className="management-pagination" aria-label={label}>
      <button type="button" disabled={page <= 1} onClick={() => change(page - 1)}>
        Trang trước
      </button>
      <span>
        Trang {page} / {Math.max(1, Math.ceil(total / 20))}
      </span>
      <button type="button" disabled={page * 20 >= total} onClick={() => change(page + 1)}>
        Trang sau
      </button>
    </nav>
  );
}

export default function FinanceReportPage() {
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const [from, setFrom] = useState(params.get('from') ?? '');
  const [to, setTo] = useState(params.get('to') ?? '');
  const [channel, setChannel] = useState(params.get('channel') ?? 'ALL');
  const [data, setData] = useState<FinanceReport | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const q = new URLSearchParams(query);
    setFrom(q.get('from') ?? '');
    setTo(q.get('to') ?? '');
    setChannel(q.get('channel') ?? 'ALL');
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setData(null);
    requestJson<FinanceReport>(`/reports/finance?${query}`)
      .then((d) => {
        if (active) {
          setData(d);
          setFrom(d.from);
          setTo(d.to);
        }
      })
      .catch((e) => {
        if (active) {
          setError(e instanceof Error ? e.message : 'Không thể tải báo cáo.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query, retry]);

  function page(key: string, p: number) {
    const q = new URLSearchParams(query);
    q.set(key, String(p));
    if (data) {
      q.set('from', data.from);
      q.set('to', data.to);
    }
    setParams(q);
  }

  return (
    <main className="management-main">
      <h1>Báo cáo tài chính nội bộ</h1>
      <p>
        Doanh thu, giá vốn số liệu đã chốt, chi phí vận hành theo lịch dịch vụ, sổ tiền theo kỳ và
        công nợ hiện tại được trình bày riêng.
      </p>

      <section className="management-section">
        <h2>Phạm vi báo cáo</h2>
        <form
          className="reconciliation-filters inventory-report-filters"
          onSubmit={(e) => {
            e.preventDefault();
            const q = new URLSearchParams({ channel });
            if (from) q.set('from', from);
            if (to) q.set('to', to);
            if (q.toString() === query) setRetry((v) => v + 1);
            else setParams(q);
          }}
        >
          <label>
            Từ ngày
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            Đến ngày (không gồm)
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
          <label>
            Kênh bán
            <select value={channel} onChange={(e) => setChannel(e.target.value)}>
              <option value="ALL">Tất cả</option>
              <option value="ONLINE">Online</option>
              <option value="POS">Tại quầy</option>
            </select>
          </label>
          <button type="submit" className="primary-button">
            Xem tài chính
          </button>
          <button type="button" onClick={() => setRetry((v) => v + 1)}>
            Tải lại
          </button>
        </form>
        <p>
          Kỳ [từ ngày, đến ngày), giờ Việt Nam. Bộ lọc kỳ/kênh không áp vào số dư công nợ hiện
          tại.
        </p>
      </section>

      {loading && <p role="status">Đang tổng hợp tài chính…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {data && (
        <>
          <FinanceExport
            key={`${data.from}/${data.to}/${data.channel}`}
            from={data.from}
            to={data.to}
            channel={data.channel}
          />
          <p>
            Thời điểm tổng hợp: {date.format(new Date(data.at))} · {data.from} đến trước {data.to}
          </p>

          <section className="management-section">
            <h2>
              {data.complete
                ? 'Báo cáo đã chốt đủ dữ liệu'
                : data.expenses.amount === null
                  ? 'Báo cáo chưa đầy đủ'
                  : 'Báo cáo tạm tính (kỳ chi phí chưa chốt hoặc cần đối soát)'}
            </h2>
            {data.expenses.amount === null ? (
              <>
                <p>Chi phí vận hành: Chưa xác định. Kết quả hoạt động: Chưa xác định.</p>
                <p>
                  Chưa có nguồn chứng từ chi phí được xác nhận và lịch phân bổ đủ điều kiện.
                  Không mặc định các khoản này bằng 0.
                </p>
              </>
            ) : (
              <>
                <p>
                  Chi phí vận hành: {money(data.expenses.amount)} ({data.expenses.status}) ·
                  Lợi nhuận hoạt động: {money(data.operatingProfit.amount)} (
                  {data.operatingProfit.status}).
                </p>
                {data.expenses.hasUnallocated && (
                  <p>
                    Chưa phân kênh (chung): {money(data.expenses.unallocatedAmount ?? null)} (do
                    tháng không phát sinh SALE để phân bổ).
                  </p>
                )}
              </>
            )}
            {!data.revenue.complete && (
              <p>Doanh thu còn nguồn cần đối soát hoặc thiếu ngày ghi nhận.</p>
            )}
            <p>
              {data.viewDiagnostics.mismatchedSales} sự kiện bán hàng cần đối chiếu giá trị lưu
              trong đơn.
            </p>
          </section>

          <section className="management-section">
            <h2>Doanh thu theo kỳ</h2>
            <div
              className="management-table-scroll"
              role="region"
              aria-label="Tổng hợp doanh thu tài chính"
              tabIndex={0}
            >
              <table className="management-table feedback-table inventory-report-stock-table">
                <thead>
                  <tr>
                    {[
                      'Kênh',
                      'SALE sau giảm giá',
                      'RETURN',
                      'Doanh thu thuần',
                      'VAT ròng / Phí giao',
                      'Cần đối soát',
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.revenue.summary.map((r) => (
                    <tr key={r.channel}>
                      <td data-label="Kênh">{r.channel}</td>
                      <td data-label="SALE sau giảm giá">{money(r.sales)}</td>
                      <td data-label="RETURN">{money(r.returns)}</td>
                      <td data-label="Doanh thu thuần">{money(r.net)}</td>
                      <td data-label="VAT ròng / Phí giao">
                        {money(r.vat)} / {money(r.shipping)}
                      </td>
                      <td data-label="Cần đối soát">{r.issues}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="management-section">
            <h2>Giá vốn theo kỳ</h2>
            <p>
              Giá vốn là tổng đã lưu khi xuất; giảm trả dùng số liệu đã chốt đã lưu. Số thiếu giữ
              nguyên là chưa xác định.
            </p>
            <div
              className="management-table-scroll"
              role="region"
              aria-label="Tổng hợp giá vốn"
              tabIndex={0}
            >
              <table className="management-table feedback-table">
                <thead>
                  <tr>
                    <th>Kênh</th>
                    <th>Giá vốn bán</th>
                    <th>Đảo giá vốn</th>
                    <th>Giá vốn ròng</th>
                    <th>Cần đối soát</th>
                  </tr>
                </thead>
                <tbody>
                  {data.costs.map((c) => (
                    <tr key={c.channel}>
                      <td data-label="Kênh">{c.channel}</td>
                      <td data-label="Giá vốn bán">{money(c.sold)}</td>
                      <td data-label="Đảo giá vốn">{money(c.reversed)}</td>
                      <td data-label="Giá vốn ròng">{money(c.net)}</td>
                      <td data-label="Cần đối soát">{c.issues}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>Các tổng chỉ gồm nguồn hợp lệ; chưa phải số chốt khi còn nguồn cần đối soát.</p>
          </section>

          {Boolean(data.expenses.entries?.length) && (
            <section className="management-section">
              <h2>
                Phân bổ chi phí vận hành · {data.expenses.totalAllocations ?? 0}
              </h2>
              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Chứng từ</th>
                      <th>Ngày / Tháng</th>
                      <th>Tổng dòng</th>
                      <th>ONLINE</th>
                      <th>POS</th>
                      <th>Chưa phân kênh</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.expenses.entries ?? []).map((entry) => (
                      <tr key={entry.allocationId}>
                        <td data-label="Chứng từ">
                          {entry.expenseCode} · {entry.channelScope}
                        </td>
                        <td data-label="Ngày / Tháng">
                          {entry.serviceDate} ({entry.periodMonth})
                        </td>
                        <td data-label="Tổng dòng">{money(entry.scheduledAmount)}</td>
                        <td data-label="ONLINE">{money(entry.onlineAmount)}</td>
                        <td data-label="POS">{money(entry.posAmount)}</td>
                        <td data-label="Chưa phân kênh">{money(entry.unallocatedAmount)}</td>
                        <td data-label="Trạng thái">{entry.effectiveStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager
                label="Phân trang chi phí tài chính"
                page={data.expensePage ?? 1}
                total={data.expenses.totalAllocations ?? 0}
                change={(p) => page('expensePage', p)}
              />
            </section>
          )}

          <section className="management-section">
            <h2>Sự kiện doanh thu / thu-hoàn · {data.revenue.total}</h2>
            {!data.revenue.entries.length ? (
              <p>Không có sự kiện doanh thu/thu-hoàn trong trang này.</p>
            ) : (
              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Nguồn</th>
                      <th>Ngày ghi nhận</th>
                      <th>Giá trị</th>
                      <th>VAT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.revenue.entries.map((e) => (
                      <tr key={e.type + e.id}>
                        <td data-label="Nguồn">
                          {e.type} #{e.id} · {e.code}
                        </td>
                        <td data-label="Ngày ghi nhận">{date.format(new Date(e.at))}</td>
                        <td data-label="Giá trị">{money(e.amount)}</td>
                        <td data-label="VAT">{money(e.vat)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              label="Phân trang sự kiện"
              page={data.page}
              total={data.revenue.total}
              change={(p) => page('page', p)}
            />
          </section>

          <section className="management-section">
            <h2>Nguồn giá vốn · {data.costTotal}</h2>
            {!data.costEntries.length ? (
              <p>Không có sự kiện giá vốn trong trang này.</p>
            ) : (
              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Nguồn</th>
                      <th>Ngày ghi nhận</th>
                      <th>Giá vốn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.costEntries.map((e) => (
                      <tr key={e.type + e.id}>
                        <td data-label="Nguồn">
                          {e.type} #{e.id} · {e.code}
                        </td>
                        <td data-label="Ngày ghi nhận">{date.format(new Date(e.at))}</td>
                        <td data-label="Giá vốn">
                          {money(e.amount)}
                          {!e.valid && ' · Cần đối soát'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              label="Phân trang giá vốn"
              page={data.costPage}
              total={data.costTotal}
              change={(p) => page('costPage', p)}
            />
          </section>

          <section className="management-section">
            <h2>Sổ tiền theo kỳ</h2>
            <p>
              Đã ghi thu {money(data.cash.inflow)} · Đã ghi chi {money(data.cash.outflow)} ·
              Thu trừ chi {money(data.cash.net)}.
            </p>
            <p>
              {data.channel === 'ALL'
                ? 'Toàn bộ sổ tiền cửa hàng.'
                : 'Chỉ bút toán xác định được kênh đã chọn.'}{' '}
              Có {data.cash.unallocated} bút toán toàn cửa hàng chưa phân được kênh trong kỳ.
            </p>
            {!data.cash.complete && <p>Sổ tiền theo phạm vi này chưa đủ điều kiện chốt.</p>}
            {!data.cash.entries.length ? (
              <p>Không có bút toán trong trang này.</p>
            ) : (
              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Ngày / Tài khoản</th>
                      <th>Hướng / Giá trị</th>
                      <th>Nguồn / Dòng đảo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cash.entries.map((e) => (
                      <tr key={e.id}>
                        <td data-label="Ngày / Tài khoản">
                          {date.format(new Date(e.at))}
                          <br />
                          {e.account}
                        </td>
                        <td data-label="Hướng / Giá trị">
                          {e.direction} · {money(e.amount)}
                        </td>
                        <td data-label="Nguồn / Dòng đảo">
                          {e.source} #{e.sourceId}
                          {e.reversalOfId && ` · Đảo #${e.reversalOfId}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              label="Phân trang sổ tiền"
              page={data.cashPage}
              total={data.cash.total}
              change={(p) => page('cashPage', p)}
            />
          </section>

          <section className="management-section">
            <h2>Công nợ hiện tại</h2>
            <p>
              CURRENT_BALANCE · asOf {date.format(new Date(data.debts.asOf))} · Toàn cửa hàng,
              không theo kỳ/kênh đang lọc.
            </p>
            {!data.debts.rows.length ? (
              <p>Không có bản ghi công nợ.</p>
            ) : (
              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Đối tượng</th>
                      <th>Tổng nghĩa vụ</th>
                      <th>Đã thanh toán</th>
                      <th>Còn lại hiện tại</th>
                      <th>Cần đối soát</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.debts.rows.map((d) => (
                      <tr key={d.party}>
                        <td data-label="Đối tượng">
                          {d.party === 'CUSTOMER'
                            ? 'Khách hàng'
                            : d.party === 'SUPPLIER'
                              ? 'Nhà cung cấp'
                              : d.party}{' '}
                          · {d.count}
                        </td>
                        <td data-label="Tổng nghĩa vụ">{money(d.total)}</td>
                        <td data-label="Đã thanh toán">{money(d.paid)}</td>
                        <td data-label="Còn lại hiện tại">{money(d.outstanding)}</td>
                        <td data-label="Cần đối soát">{d.issues}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p>Báo cáo quản trị nội bộ, không phải báo cáo tài chính hoặc báo cáo thuế chính thức.</p>
        </>
      )}
    </main>
  );
}
