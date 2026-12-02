import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestJson } from '../../services/http-client';

interface StockAlert {
  id: string; sku: string; name: string; onHand: number | null; reserved: number | null;
  quarantine: number | null; minimum: number | null; available: string | null;
  state: 'LOW' | 'INCONSISTENT'; shortfall: string | null;
}
interface Alerts { total: number; low: number; inconsistent: number; entries: StockAlert[] }

export default function InventoryAlertsPage() {
  const [page, setPage] = useState(1), [state, setState] = useState(''), [search, setSearch] = useState('');
  const [draft, setDraft] = useState(''), [retry, setRetry] = useState(0);
  const [data, setData] = useState<Alerts | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setData(null);
    const query = new URLSearchParams({ page: String(page), state, q: search });
    requestJson<Alerts>(`/inventory/alerts?${query}`).then(value => { if (active) setData(value); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải tồn kho.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, state, search, retry]);
  return <main className="management-main"><h1>Cảnh báo tồn kho</h1>
    <p>Tồn khả dụng = tồn thực tế − đang giữ − cách ly. Ngưỡng nội bộ áp dụng riêng cho từng SKU.</p>
    <Link to="/management/inventory/alerts/notifications">Lịch sử cảnh báo tồn thấp</Link>
    <section className="management-section"><form className="reconciliation-filters" onSubmit={event => {
      event.preventDefault(); setPage(1); setSearch(draft.trim());
    }}>
      <label htmlFor="stock-search">SKU hoặc tên sản phẩm</label>
      <input id="stock-search" maxLength={100} value={draft} onChange={event => setDraft(event.target.value)} />
      <button type="submit">Tìm tồn kho</button>
      <label htmlFor="stock-state">Loại cảnh báo</label>
      <select id="stock-state" value={state} onChange={event => { setPage(1); setState(event.target.value); }}>
        <option value="">Tất cả cảnh báo</option><option value="LOW">Tồn thấp</option>
        <option value="INCONSISTENT">Cần đối soát dữ liệu</option>
      </select>
      <button type="button" onClick={() => setRetry(value => value + 1)}>Tải lại</button>
    </form></section>
    {loading && <p role="status">Đang kiểm tra tồn kho…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {data && <section className="management-section"><h2>Kết quả · {data.total} SKU</h2>
      <p>Theo bộ lọc: {data.low} tồn thấp · {data.inconsistent} cần đối soát.</p>
      <p>SKU cần đối soát phải được kiểm tra trước khi đề xuất nhập. Màn hình này không tự tạo đơn nhập.</p>
      {!data.entries.length ? <p className="management-empty">Không có cảnh báo phù hợp.</p> :
        <div className="management-table-scroll"><table className="management-table feedback-table">
          <thead><tr><th>Sản phẩm</th><th>Thực tế</th><th>Đang giữ</th><th>Cách ly</th><th>Khả dụng</th><th>Ngưỡng</th><th>Xử lý</th></tr></thead>
          <tbody>{data.entries.map(row => <tr key={row.id}>
            <td data-label="Sản phẩm">{row.sku}<br />{row.name}</td>
            <td data-label="Thực tế">{row.onHand ?? 'Chưa có'}</td>
            <td data-label="Đang giữ">{row.reserved ?? 'Chưa có'}</td>
            <td data-label="Cách ly">{row.quarantine ?? 'Chưa có'}</td>
            <td data-label="Khả dụng">{row.available ?? 'Chưa có'}</td>
            <td data-label="Ngưỡng">{row.minimum ?? 'Chưa có'}</td>
            <td data-label="Xử lý">{row.state === 'LOW' ? <><span>{`Tồn thấp · thiếu ${row.shortfall} so với ngưỡng`}</span><br/><Link to={`/management/purchase-orders/new?${new URLSearchParams({sku:row.sku})}`}>Xem xét đặt nhập {row.sku}</Link></> : 'Cần đối soát dữ liệu'}</td>
          </tr>)}</tbody>
        </table></div>}
      {data.total > 20 && <nav className="management-pagination" aria-label="Phân trang cảnh báo">
        <button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total / 20)}</span>
        <button disabled={page * 20 >= data.total} onClick={() => setPage(value => value + 1)}>Trang sau</button>
      </nav>}
    </section>}
  </main>;
}
