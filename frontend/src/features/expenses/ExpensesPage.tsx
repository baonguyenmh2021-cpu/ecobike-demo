import { useEffect, useMemo, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import '../dashboard/dashboard.css';
import '../reporting/inventory-report.css';
import './expenses.css';
import {
  closeExpensePeriod,
  confirmExpense,
  createExpenseAdjustment,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_CHANNEL_SCOPES,
  getExpenseDetail,
  getExpensePeriods,
  listExpenses,
  type ExpenseCategory,
  type ExpenseChannelScope,
  type ExpenseDetailResponse,
  type ExpenseListResponse,
  type ExpensePeriodMonthSummary,
  type ScheduleLineInput,
} from './expenses.api';

const timestampFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function formatMoney(value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return 'Chưa xác định';
  }
  return `${value.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} VND`;
}

function parseCentsOrNull(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!/^-?(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [whole, frac = ''] = unsigned.split('.');
  const cents = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  return negative ? -cents : cents;
}

function formatCents(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  const whole = abs / 100n;
  const frac = String(abs % 100n).padStart(2, '0');
  return `${sign}${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}.${frac} VND`;
}

function statusLabel(status: string): string {
  if (status === 'COMPLETE' || status === 'FROZEN' || status === 'CLOSED') {
    return 'Đã chốt / Đóng băng';
  }
  if (status === 'PROVISIONAL_UNALLOCATED' || status === 'UNALLOCATED') {
    return 'Chưa phân kênh hết';
  }
  if (status === 'PROVISIONAL' || status === 'OPEN') {
    return 'Tạm tính (kỳ mở)';
  }
  if (status === 'OPEN_PERIOD_UNCLOSED') {
    return 'Kỳ mở chưa có chi phí';
  }
  if (status === 'STORAGE_REVIEW_REQUIRED') {
    return 'Chưa bật lưu trữ 60 bảng';
  }
  return status;
}

function statusBadgeClass(status: string): string {
  if (status === 'COMPLETE' || status === 'FROZEN' || status === 'CLOSED') {
    return 'expense-badge expense-badge-frozen';
  }
  if (status === 'PROVISIONAL_UNALLOCATED' || status === 'UNALLOCATED') {
    return 'expense-badge expense-badge-unallocated';
  }
  return 'expense-badge expense-badge-provisional';
}

function newIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000';
}

export default function ExpensesPage() {
  const session = useOutletContext<AuthSession | undefined>();
  const canWrite = Boolean(session?.permissions.includes('UC41'));
  const csrfToken = session?.csrfToken ?? '';

  const [params, setParams] = useSearchParams();
  const query = params.toString();

  const [from, setFrom] = useState(params.get('from') ?? '');
  const [to, setTo] = useState(params.get('to') ?? '');
  const [channel, setChannel] = useState(params.get('channel') ?? 'ALL');

  const [data, setData] = useState<ExpenseListResponse | null>(null);
  const [periods, setPeriods] = useState<ExpensePeriodMonthSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  // Confirm voucher form state
  const [sourceType, setSourceType] = useState('ACCOUNTING_VOUCHER');
  const [sourceId, setSourceId] = useState('');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('RENT');
  const [channelScope, setChannelScope] = useState<ExpenseChannelScope>('SHARED');
  const [documentRef, setDocumentRef] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [schedule, setSchedule] = useState<ScheduleLineInput[]>([
    { serviceDate: new Date().toISOString().slice(0, 10), amount: '' },
  ]);
  const [confirmKey, setConfirmKey] = useState(newIdempotencyKey);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  // Selected voucher detail & adjustment state
  const [selectedDetail, setSelectedDetail] = useState<ExpenseDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [adjChannel, setAdjChannel] = useState<ExpenseChannelScope>('SHARED');
  const [adjDocRef, setAdjDocRef] = useState('');
  const [adjDescription, setAdjDescription] = useState('');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjSchedule, setAdjSchedule] = useState<ScheduleLineInput[]>([
    { serviceDate: new Date().toISOString().slice(0, 10), amount: '' },
  ]);
  const [adjKey, setAdjKey] = useState(newIdempotencyKey);
  const [adjBusy, setAdjBusy] = useState(false);
  const [adjError, setAdjError] = useState('');

  // Period close state
  const [closingMonth, setClosingMonth] = useState<string | null>(null);
  const [closeKeyMap, setCloseKeyMap] = useState<Record<string, string>>({});

  useEffect(() => {
    const next = new URLSearchParams(query);
    setFrom(next.get('from') ?? '');
    setTo(next.get('to') ?? '');
    setChannel(next.get('channel') ?? 'ALL');
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setData(null);

    const periodParams = new URLSearchParams(query);
    periodParams.delete('page');
    const periodQuery = periodParams.toString();

    Promise.all([listExpenses(query), getExpensePeriods(periodQuery)])
      .then(([listRes, periodsRes]) => {
        if (!active) return;
        setData(listRes);
        setPeriods(periodsRes.periods);
        setFrom(listRes.from);
        setTo(listRes.to);
        setChannel(listRes.channel);
      })
      .catch((cause) => {
        if (!active) return;
        setError(
          cause instanceof Error ? cause.message : 'Không thể tải danh sách chi phí.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, retryCount]);

  const scheduleValidation = useMemo(() => {
    const headerCents = parseCentsOrNull(amount);
    let sumCents = 0n;
    for (const line of schedule) {
      const lineCents = parseCentsOrNull(line.amount);
      if (lineCents === null || lineCents <= 0n || !line.serviceDate) {
        return { valid: false, message: 'Mỗi dòng lịch phải có ngày hợp lệ và số tiền dương.' };
      }
      sumCents += lineCents;
    }
    if (headerCents === null || headerCents <= 0n) {
      return { valid: false, message: 'Nhập tổng tiền chứng từ dương.' };
    }
    if (sumCents !== headerCents) {
      return {
        valid: false,
        message: `Tổng lịch (${formatCents(sumCents)}) chưa khớp tổng chứng từ (${formatCents(headerCents)}).`,
      };
    }
    return { valid: true, message: `Đã khớp tổng lịch ${formatCents(sumCents)}.` };
  }, [amount, schedule]);

  function handleFilterSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams({ channel });
    if (from) next.set('from', from);
    if (to) next.set('to', to);
    if (next.toString() === query) {
      setRetryCount((v) => v + 1);
    } else {
      setParams(next);
    }
  }

  function handlePageChange(nextPage: number) {
    const next = new URLSearchParams(query);
    next.set('page', String(nextPage));
    if (data) {
      next.set('from', data.from);
      next.set('to', data.to);
    }
    setParams(next);
  }

  function updateScheduleLine(index: number, patch: Partial<ScheduleLineInput>) {
    setSchedule((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)),
    );
    setConfirmKey(newIdempotencyKey());
  }

  async function handleConfirmSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setConfirmError('');
    setNotice('');

    if (!scheduleValidation.valid) {
      setConfirmError(scheduleValidation.message);
      return;
    }

    setConfirmBusy(true);
    try {
      const created = await confirmExpense(csrfToken, confirmKey, {
        sourceType,
        ...(sourceId.trim() ? { sourceId: sourceId.trim() } : {}),
        expenseCategory,
        channelScope,
        documentRef: documentRef.trim(),
        ...(evidenceUrl.trim() ? { evidenceUrl: evidenceUrl.trim() } : {}),
        description: description.trim(),
        amount: amount.trim(),
        schedule: schedule.map((row) => ({
          serviceDate: row.serviceDate,
          amount: row.amount.trim(),
        })),
      });

      setNotice(`Đã xác nhận chứng từ chi phí ${created.code} (${formatMoney(created.amount)}).`);
      setDocumentRef('');
      setEvidenceUrl('');
      setDescription('');
      setSourceId('');
      setAmount('');
      setSchedule([{ serviceDate: data?.from ?? new Date().toISOString().slice(0, 10), amount: '' }]);
      setConfirmKey(newIdempotencyKey());
      setRetryCount((v) => v + 1);
    } catch (cause) {
      setConfirmError(
        cause instanceof Error ? cause.message : 'Không thể xác nhận chứng từ chi phí.',
      );
    } finally {
      setConfirmBusy(false);
    }
  }

  async function openDetail(id: string) {
    setDetailLoading(true);
    setDetailError('');
    setAdjError('');
    try {
      const detail = await getExpenseDetail(id);
      setSelectedDetail(detail);
      setAdjChannel(detail.channelScope);
      setAdjDocRef(`DC-${detail.documentRef}`.slice(0, 60));
      setAdjDescription('');
      setAdjAmount('');
      setAdjSchedule([
        {
          serviceDate: data?.from ?? detail.allocations[0]?.serviceDate ?? new Date().toISOString().slice(0, 10),
          amount: '',
        },
      ]);
      setAdjKey(newIdempotencyKey());
    } catch (cause) {
      setDetailError(
        cause instanceof Error ? cause.message : 'Không thể tải chi tiết chứng từ.',
      );
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleAdjustSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDetail) return;
    setAdjError('');
    setNotice('');

    const totalCents = parseCentsOrNull(adjAmount);
    if (totalCents === null || totalCents === 0n) {
      setAdjError('Số tiền điều chỉnh phải khác 0 (âm để giảm, dương để bổ sung).');
      return;
    }

    setAdjBusy(true);
    try {
      const created = await createExpenseAdjustment(selectedDetail.id, csrfToken, adjKey, {
        expectedVersion: selectedDetail.version,
        channelScope: adjChannel,
        documentRef: adjDocRef.trim(),
        description: adjDescription.trim(),
        amount: adjAmount.trim(),
        schedule: adjSchedule.map((row) => ({
          serviceDate: row.serviceDate,
          amount: row.amount.trim(),
        })),
      });
      setNotice(
        `Đã lập bút toán điều chỉnh ${created.code} (${formatMoney(created.amount)}) tham chiếu ${selectedDetail.code}.`,
      );
      setAdjKey(newIdempotencyKey());
      await openDetail(selectedDetail.id);
      setRetryCount((v) => v + 1);
    } catch (cause) {
      setAdjError(
        cause instanceof Error ? cause.message : 'Không thể lập bút toán điều chỉnh.',
      );
    } finally {
      setAdjBusy(false);
    }
  }

  async function handleClosePeriod(period: ExpensePeriodMonthSummary) {
    setError('');
    setNotice('');
    setClosingMonth(period.periodMonth);
    const key = closeKeyMap[period.periodMonth] ?? newIdempotencyKey();
    setCloseKeyMap((prev) => ({ ...prev, [period.periodMonth]: key }));
    try {
      const closed = await closeExpensePeriod(
        period.periodMonth,
        csrfToken,
        key,
        period.version,
      );
      setNotice(
        `Đã chốt kỳ chi phí ${closed.periodMonth}. Tỷ trọng phân bổ đã được đóng băng (${formatMoney(closed.totalExpense)}).`,
      );
      setCloseKeyMap((prev) => {
        const next = { ...prev };
        delete next[period.periodMonth];
        return next;
      });
      setRetryCount((v) => v + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể chốt kỳ chi phí.');
    } finally {
      setClosingMonth(null);
    }
  }

  return (
    <main className="management-main">
      <h1>Chi phí vận hành &amp; chốt kỳ</h1>
      <p>
        Kế toán xác nhận chứng từ chi phí, lập lịch phân bổ theo ngày dịch vụ (không dùng dòng
        chi tiền mặt thô) và chốt kỳ tháng để cố định lợi nhuận hoạt động.
      </p>

      <section className="management-section" aria-label="Bộ lọc chi phí">
        <h2>Kỳ &amp; kênh phân bổ</h2>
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
            Kênh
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
            Xem chi phí
          </button>
          <button type="button" onClick={() => setRetryCount((v) => v + 1)}>
            Tải lại
          </button>
        </form>
      </section>

      {notice && (
        <p role="status" className="expense-success">
          {notice}
        </p>
      )}
      {loading && <p role="status">Đang tải dữ liệu chi phí vận hành…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {data && (
        <>
          <section className="management-section" aria-label="Tổng hợp chi phí kỳ">
            <h2>Tổng hợp chi phí trong kỳ</h2>
            <p className="dashboard-note">
              Phạm vi: {data.from} đến trước {data.to} · Kênh: {data.channel} ·{' '}
              <span className={statusBadgeClass(data.summary.status)}>
                {statusLabel(data.summary.status)}
              </span>
            </p>
            <dl className="dashboard-facts">
              <div>
                <dt>Tổng chi phí xác nhận</dt>
                <dd>{formatMoney(data.summary.amount)}</dd>
              </div>
              <div>
                <dt>Phân bổ ONLINE</dt>
                <dd>{formatMoney(data.summary.onlineAmount)}</dd>
              </div>
              <div>
                <dt>Phân bổ POS</dt>
                <dd>{formatMoney(data.summary.posAmount)}</dd>
              </div>
              <div>
                <dt>Chưa phân kênh (chung)</dt>
                <dd>{formatMoney(data.summary.unallocatedAmount)}</dd>
              </div>
            </dl>
          </section>

          {canWrite && (
            <section className="management-section" aria-label="Xác nhận chứng từ chi phí mới">
              <h2>Ghi nhận chứng từ chi phí mới</h2>
              <form onSubmit={handleConfirmSubmit}>
                <div className="expense-form-grid">
                  <label>
                    Loại chứng từ nguồn
                    <select
                      value={sourceType}
                      onChange={(event) => {
                        setSourceType(event.target.value);
                        setConfirmKey(newIdempotencyKey());
                      }}
                    >
                      <option value="ACCOUNTING_VOUCHER">Chứng từ kế toán nội bộ</option>
                      <option value="RENT_CONTRACT">Hợp đồng thuê</option>
                      <option value="UTILITIES_BILL">Hóa đơn điện nước / mạng</option>
                      <option value="SUPPLIER_BILL">Hóa đơn dịch vụ NCC</option>
                      <option value="MAINTENANCE_TICKET">Phiếu bảo trì cửa hàng</option>
                    </select>
                  </label>
                  {sourceType !== 'ACCOUNTING_VOUCHER' && (
                    <label>
                      ID chứng từ nguồn
                      <input
                        type="text"
                        required
                        value={sourceId}
                        onChange={(event) => {
                          setSourceId(event.target.value);
                          setConfirmKey(newIdempotencyKey());
                        }}
                        placeholder="Số nguyên dương, ví dụ: 1001"
                      />
                    </label>
                  )}
                  <label>
                    Nhóm chi phí
                    <select
                      value={expenseCategory}
                      onChange={(event) => {
                        setExpenseCategory(event.target.value as ExpenseCategory);
                        setConfirmKey(newIdempotencyKey());
                      }}
                    >
                      {EXPENSE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {EXPENSE_CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Phạm vi kênh phân bổ
                    <select
                      value={channelScope}
                      onChange={(event) => {
                        setChannelScope(event.target.value as ExpenseChannelScope);
                        setConfirmKey(newIdempotencyKey());
                      }}
                    >
                      {EXPENSE_CHANNEL_SCOPES.map((scope) => (
                        <option key={scope} value={scope}>
                          {scope === 'SHARED'
                            ? 'Dùng chung (chia theo SALE tháng)'
                            : scope === 'ONLINE'
                              ? 'Trực tiếp ONLINE'
                              : 'Trực tiếp POS'}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Số hiệu chứng từ
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={documentRef}
                      onChange={(event) => {
                        setDocumentRef(event.target.value);
                        setConfirmKey(newIdempotencyKey());
                      }}
                      placeholder="VD: HD-THUE-2026-12"
                    />
                  </label>
                  <label>
                    Tổng tiền chứng từ (VND)
                    <input
                      type="text"
                      required
                      inputMode="decimal"
                      value={amount}
                      onChange={(event) => {
                        setAmount(event.target.value);
                        setConfirmKey(newIdempotencyKey());
                      }}
                      placeholder="VD: 12000000.00"
                    />
                  </label>
                  <label>
                    Link minh chứng (tùy chọn, https:// hoặc /assets/...)
                    <input
                      type="text"
                      value={evidenceUrl}
                      onChange={(event) => {
                        setEvidenceUrl(event.target.value);
                        setConfirmKey(newIdempotencyKey());
                      }}
                      placeholder="https://..."
                    />
                  </label>
                  <label className="expense-form-full">
                    Diễn giải chi phí
                    <input
                      type="text"
                      required
                      minLength={5}
                      value={description}
                      onChange={(event) => {
                        setDescription(event.target.value);
                        setConfirmKey(newIdempotencyKey());
                      }}
                      placeholder="Nội dung chi phí tối thiểu 5 ký tự"
                    />
                  </label>
                </div>

                <div className="expense-schedule-box">
                  <div className="expense-schedule-header">
                    <strong>Lịch phân bổ dịch vụ theo tháng</strong>
                    <button
                      type="button"
                      className="expense-secondary-button"
                      onClick={() => {
                        setSchedule((prev) => [
                          ...prev,
                          { serviceDate: data.from, amount: '' },
                        ]);
                        setConfirmKey(newIdempotencyKey());
                      }}
                    >
                      + Thêm dòng lịch
                    </button>
                  </div>

                  {schedule.map((line, index) => (
                    <div key={index} className="expense-schedule-row">
                      <label>
                        Ngày dịch vụ (#{index + 1})
                        <input
                          type="date"
                          required
                          value={line.serviceDate}
                          onChange={(event) =>
                            updateScheduleLine(index, { serviceDate: event.target.value })
                          }
                        />
                      </label>
                      <label>
                        Số tiền kỳ (VND)
                        <input
                          type="text"
                          required
                          inputMode="decimal"
                          value={line.amount}
                          onChange={(event) =>
                            updateScheduleLine(index, { amount: event.target.value })
                          }
                          placeholder="VD: 6000000.00"
                        />
                      </label>
                      <button
                        type="button"
                        className="expense-secondary-button"
                        disabled={schedule.length <= 1}
                        onClick={() => {
                          setSchedule((prev) => prev.filter((_, i) => i !== index));
                          setConfirmKey(newIdempotencyKey());
                        }}
                      >
                        Xóa dòng
                      </button>
                    </div>
                  ))}
                  <p className="dashboard-note">{scheduleValidation.message}</p>
                </div>

                {confirmError && (
                  <p role="alert" className="form-error">
                    {confirmError}
                  </p>
                )}

                <div className="expense-actions-row">
                  <button
                    type="submit"
                    className="primary-button"
                    disabled={confirmBusy}
                  >
                    {confirmBusy ? 'Đang xác nhận…' : 'Xác nhận chứng từ'}
                  </button>
                </div>
              </form>
            </section>
          )}

          <section className="management-section" aria-label="Chốt kỳ chi phí tháng">
            <h2>Tình trạng chốt kỳ tháng</h2>
            {!periods.length ? (
              <p className="management-empty">Không có tháng nào trong khoảng đang lọc.</p>
            ) : (
              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Tháng</th>
                      <th>Trạng thái</th>
                      <th>SALE ONLINE</th>
                      <th>SALE POS</th>
                      <th>Tổng chi phí</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {periods.map((period) => (
                      <tr key={period.periodMonth}>
                        <td data-label="Tháng">{period.periodMonth}</td>
                        <td data-label="Trạng thái">
                          <span className={statusBadgeClass(period.status)}>
                            {statusLabel(period.status)} (v{period.version})
                          </span>
                        </td>
                        <td data-label="SALE ONLINE">{formatMoney(period.onlineSale)}</td>
                        <td data-label="SALE POS">{formatMoney(period.posSale)}</td>
                        <td data-label="Tổng chi phí">{formatMoney(period.totalExpense)}</td>
                        <td data-label="Thao tác">
                          {period.status === 'CLOSED' ? (
                            <span>
                              Chốt lúc{' '}
                              {period.closedAt
                                ? timestampFormatter.format(new Date(period.closedAt))
                                : '—'}
                            </span>
                          ) : canWrite ? (
                            <button
                              type="button"
                              className="expense-secondary-button"
                              disabled={closingMonth === period.periodMonth}
                              onClick={() => handleClosePeriod(period)}
                            >
                              {closingMonth === period.periodMonth
                                ? 'Đang chốt…'
                                : `Chốt kỳ ${period.periodMonth}`}
                            </button>
                          ) : (
                            <span>Kỳ mở (chỉ Kế toán chốt)</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="management-section" aria-label="Danh sách chứng từ chi phí">
            <h2>Chứng từ chi phí đã xác nhận ({data.totalVouchers})</h2>
            {!data.vouchers.length ? (
              <p className="management-empty">
                Chưa có chứng từ chi phí nào phát sinh dịch vụ trong kỳ này.
              </p>
            ) : (
              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Mã chứng từ</th>
                      <th>Nhóm / Kênh</th>
                      <th>Số hiệu &amp; Diễn giải</th>
                      <th>Số tiền</th>
                      <th>Trạng thái</th>
                      <th>Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.vouchers.map((voucher) => (
                      <tr key={voucher.id}>
                        <td data-label="Mã chứng từ">
                          {voucher.code} (v{voucher.version})
                        </td>
                        <td data-label="Nhóm / Kênh">
                          {voucher.expenseCategory} · {voucher.channelScope}
                        </td>
                        <td data-label="Số hiệu & Diễn giải">
                          <strong>{voucher.documentRef}</strong>
                          <div>{voucher.description}</div>
                        </td>
                        <td data-label="Số tiền">{formatMoney(voucher.amount)}</td>
                        <td data-label="Trạng thái">
                          {voucher.correctionOfId
                            ? `Điều chỉnh (#${voucher.correctionOfId})`
                            : 'Chứng từ gốc'}
                        </td>
                        <td data-label="Chi tiết">
                          <button
                            type="button"
                            className="expense-secondary-button"
                            onClick={() => openDetail(voucher.id)}
                          >
                            Xem / Điều chỉnh
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <nav className="management-pagination" aria-label="Phân trang chứng từ chi phí">
              <button
                type="button"
                disabled={data.page <= 1}
                onClick={() => handlePageChange(data.page - 1)}
              >
                Trang trước
              </button>
              <span>
                Trang {data.page} / {Math.max(1, Math.ceil(data.totalVouchers / data.pageSize))}
              </span>
              <button
                type="button"
                disabled={data.page * data.pageSize >= data.totalVouchers}
                onClick={() => handlePageChange(data.page + 1)}
              >
                Trang sau
              </button>
            </nav>
          </section>

          {detailLoading && <p role="status">Đang tải chi tiết chứng từ…</p>}
          {detailError && (
            <p role="alert" className="form-error">
              {detailError}
            </p>
          )}

          {selectedDetail && (
            <section
              className="management-section expense-detail-panel"
              aria-label="Chi tiết và điều chỉnh chứng từ"
            >
              <h2>
                Chi tiết chứng từ {selectedDetail.code} (v{selectedDetail.version})
              </h2>
              <p className="dashboard-note">
                Nguồn: {selectedDetail.sourceType} #{selectedDetail.sourceId} · Người xác
                nhận: {selectedDetail.confirmedByUsername} · Tổng tiền:{' '}
                {formatMoney(selectedDetail.amount)}
              </p>

              <div className="management-table-scroll">
                <table className="management-table feedback-table">
                  <thead>
                    <tr>
                      <th>Dòng</th>
                      <th>Ngày dịch vụ</th>
                      <th>Tháng</th>
                      <th>Số tiền lịch</th>
                      <th>ONLINE</th>
                      <th>POS</th>
                      <th>Chưa phân kênh</th>
                      <th>Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedDetail.allocations.map((line) => (
                      <tr key={line.id}>
                        <td data-label="Dòng">#{line.lineNo}</td>
                        <td data-label="Ngày dịch vụ">{line.serviceDate}</td>
                        <td data-label="Tháng">{line.periodMonth}</td>
                        <td data-label="Số tiền lịch">{formatMoney(line.scheduledAmount)}</td>
                        <td data-label="ONLINE">{formatMoney(line.onlineAmount)}</td>
                        <td data-label="POS">{formatMoney(line.posAmount)}</td>
                        <td data-label="Chưa phân kênh">
                          {formatMoney(line.unallocatedAmount)}
                        </td>
                        <td data-label="Trạng thái">
                          <span className={statusBadgeClass(line.allocationStatus)}>
                            {statusLabel(line.allocationStatus)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedDetail.adjustments.length > 0 && (
                <div className="expense-schedule-box">
                  <strong>Lịch sử bút toán điều chỉnh đã ghi nhận:</strong>
                  <ul>
                    {selectedDetail.adjustments.map((adj) => (
                      <li key={adj.id}>
                        {adj.code} ({adj.documentRef}): {formatMoney(adj.amount)} —{' '}
                        {adj.description}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {canWrite && !selectedDetail.correctionOfId && (
                <form className="expense-schedule-box" onSubmit={handleAdjustSubmit}>
                  <h3>Lập bút toán điều chỉnh sang kỳ đang OPEN</h3>
                  <div className="expense-form-grid">
                    <label>
                      Phạm vi kênh điều chỉnh
                      <select
                        value={adjChannel}
                        onChange={(event) => {
                          setAdjChannel(event.target.value as ExpenseChannelScope);
                          setAdjKey(newIdempotencyKey());
                        }}
                      >
                        {EXPENSE_CHANNEL_SCOPES.map((scope) => (
                          <option key={scope} value={scope}>
                            {scope}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Số hiệu chứng từ điều chỉnh
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={adjDocRef}
                        onChange={(event) => {
                          setAdjDocRef(event.target.value);
                          setAdjKey(newIdempotencyKey());
                        }}
                      />
                    </label>
                    <label>
                      Số tiền điều chỉnh (có thể âm)
                      <input
                        type="text"
                        required
                        inputMode="decimal"
                        value={adjAmount}
                        onChange={(event) => {
                          setAdjAmount(event.target.value);
                          setAdjKey(newIdempotencyKey());
                        }}
                        placeholder="VD: -500000.00"
                      />
                    </label>
                    <label className="expense-form-full">
                      Lý do điều chỉnh
                      <input
                        type="text"
                        required
                        minLength={5}
                        value={adjDescription}
                        onChange={(event) => {
                          setAdjDescription(event.target.value);
                          setAdjKey(newIdempotencyKey());
                        }}
                        placeholder="Ghi nhận chênh lệch vào tháng đang OPEN"
                      />
                    </label>
                  </div>

                  {adjSchedule.map((line, index) => (
                    <div key={index} className="expense-schedule-row">
                      <label>
                        Ngày dịch vụ điều chỉnh
                        <input
                          type="date"
                          required
                          value={line.serviceDate}
                          onChange={(event) => {
                            const val = event.target.value;
                            setAdjSchedule((prev) =>
                              prev.map((row, idx) =>
                                idx === index ? { ...row, serviceDate: val } : row,
                              ),
                            );
                            setAdjKey(newIdempotencyKey());
                          }}
                        />
                      </label>
                      <label>
                        Số tiền điều chỉnh kỳ
                        <input
                          type="text"
                          required
                          inputMode="decimal"
                          value={line.amount}
                          onChange={(event) => {
                            const val = event.target.value;
                            setAdjSchedule((prev) =>
                              prev.map((row, idx) =>
                                idx === index ? { ...row, amount: val } : row,
                              ),
                            );
                            setAdjKey(newIdempotencyKey());
                          }}
                        />
                      </label>
                      <span />
                    </div>
                  ))}

                  {adjError && (
                    <p role="alert" className="form-error">
                      {adjError}
                    </p>
                  )}
                  <div className="expense-actions-row">
                    <button type="submit" className="primary-button" disabled={adjBusy}>
                      {adjBusy ? 'Đang ghi điều chỉnh…' : 'Ghi bút toán điều chỉnh'}
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          <section className="management-section" aria-label="Chi tiết phân bổ chi phí">
            <h2>Lịch phân bổ chi phí trong kỳ ({data.summary.totalAllocations} dòng)</h2>
            {!data.summary.entries.length ? (
              <p className="management-empty">Không có dòng phân bổ nào trong kỳ.</p>
            ) : (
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
                    {data.summary.entries.map((entry) => (
                      <tr key={entry.allocationId}>
                        <td data-label="Chứng từ">
                          {entry.expenseCode} · {entry.channelScope}
                        </td>
                        <td data-label="Ngày / Tháng">
                          {entry.serviceDate} ({entry.periodMonth})
                        </td>
                        <td data-label="Tổng dòng">{formatMoney(entry.scheduledAmount)}</td>
                        <td data-label="ONLINE">{formatMoney(entry.onlineAmount)}</td>
                        <td data-label="POS">{formatMoney(entry.posAmount)}</td>
                        <td data-label="Chưa phân kênh">
                          {formatMoney(entry.unallocatedAmount)}
                        </td>
                        <td data-label="Trạng thái">
                          <span className={statusBadgeClass(entry.effectiveStatus)}>
                            {statusLabel(entry.effectiveStatus)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
