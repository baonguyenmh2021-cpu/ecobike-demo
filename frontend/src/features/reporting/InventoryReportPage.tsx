import {useEffect, useState} from 'react';
import {Link, useParams, useSearchParams} from 'react-router-dom';
import {inventoryReport, type InventoryReport} from './inventory-report.api';
import {ApiRequestError} from '../../services/http-client';
import './inventory-report.css';

const shown = (value: string | number | null) => value ?? 'Chưa có';
const timestamp = (value: string) => new Intl.DateTimeFormat('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short', timeStyle: 'medium'}).format(new Date(value));
function Pager({page, total, name, change}: {page: number; total: number; name: string; change: (page: number) => void}) {
  return <nav className="management-pagination" aria-label={name}>
    <button disabled={page <= 1} onClick={() => change(page - 1)}>Trang trước</button>
    <span>Trang {page} / {Math.max(1, Math.ceil(total / 20))}</span>
    <button disabled={page * 20 >= total} onClick={() => change(page + 1)}>Trang sau</button>
  </nav>;
}
export default function InventoryReportPage() {
  const {id} = useParams();
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const [sku, setSku] = useState(params.get('sku') ?? '');
  const [from, setFrom] = useState(params.get('from') ?? ''), [to, setTo] = useState(params.get('to') ?? '');
  const [data, setData] = useState<InventoryReport | null>(null), [loading, setLoading] = useState(true);
  const [error, setError] = useState(''), [retry, setRetry] = useState(0);
  useEffect(() => {
    setSku(params.get('sku') ?? ''); setFrom(params.get('from') ?? ''); setTo(params.get('to') ?? '');
  }, [query]); // URL is the applied filter, including browser Back/Forward.
  useEffect(() => {
    let active = true; setLoading(true); setError(''); setData(null);
    inventoryReport(new URLSearchParams(query), id).then(value => {
      if (active) {setData(value); setFrom(value.from); setTo(value.to);}
    }).catch(cause => {if (active) setError(cause instanceof ApiRequestError && cause.status === 400
      ? `${cause.message} Kiểm tra SKU, ngày YYYY-MM-DD, từ ngày nhỏ hơn đến ngày và số trang.`
      : cause instanceof Error ? cause.message : 'Không thể tải báo cáo.');})
      .finally(() => {if (active) setLoading(false);});
    return () => {active = false;};
  }, [query, id, retry]);
  function changePage(key: string, value: number) {
    const next = new URLSearchParams(query); next.set(key, String(value));
    if (data) {next.set('from', data.from); next.set('to', data.to);} setParams(next);
  }
  const period = new URLSearchParams(data ? {from: data.from, to: data.to} : {});
  return <main className="management-main"><h1>Báo cáo tồn kho</h1>
    <p>Một kho · Số tồn hiện tại. Biến động theo kỳ không phải số tồn lịch sử. Chỉ dành cho nội bộ.</p>
    {id && <Link to={`/management/inventory-report?${period}`}>Về danh sách SKU</Link>}
    <section className="management-section"><h2>Phạm vi báo cáo</h2>
      <form className="reconciliation-filters inventory-report-filters" onSubmit={event => {event.preventDefault();
        const next = new URLSearchParams(); if (!id && sku.trim()) next.set('sku', sku.trim());
        if (from) next.set('from', from); if (to) next.set('to', to);
        if (next.toString() === query) setRetry(v => v + 1); else setParams(next);
      }}>
        {!id && <label>SKU chính xác<input value={sku} maxLength={100} onChange={e => setSku(e.target.value)}/></label>}
        <label>Từ ngày<input type="date" value={from} onChange={e => setFrom(e.target.value)}/></label>
        <label>Đến ngày (không gồm)<input type="date" value={to} onChange={e => setTo(e.target.value)}/></label>
        <button className="primary-button" type="submit">Xem báo cáo</button>
        <button type="button" onClick={() => setRetry(v => v + 1)}>Tải lại</button>
      </form>
      <p>Kỳ [từ ngày, đến ngày), múi giờ Asia/Ho_Chi_Minh. Mặc định tháng hiện tại.</p>
    </section>
    {loading && <p role="status">Đang tổng hợp tồn kho…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {data && <>
      <p>Chốt lúc {timestamp(data.at)} · {data.from} đến trước {data.to} · {data.total} SKU</p>
      <section className="management-section"><h2>Tồn hiện tại & biến động trong kỳ</h2>
        <p>Khả dụng = vật lý − đang giữ − cách ly. Ngưỡng thấp khi khả dụng nhỏ hơn mức tối thiểu.</p>
        {!data.entries.length ? <p className="management-empty">Không có SKU phù hợp.</p> :
          <div className="management-table-scroll" role="region" aria-label="Bảng tồn kho hiện tại" tabIndex={0}><table className="management-table feedback-table inventory-report-stock-table">
            <thead><tr>{['SKU / Sản phẩm', 'Vật lý', 'Đang giữ', 'Cách ly', 'Khả dụng', 'Ngưỡng', 'Nhập / Xuất / Ròng', 'Đối soát'].map(t => <th key={t}>{t}</th>)}</tr></thead>
            <tbody>{data.entries.map(row => <tr key={row.id}>
              <td data-label="SKU / Sản phẩm">{id ? row.sku : <Link to={`/management/inventory-report/${row.id}?${period}`}>{row.sku}</Link>}<br/>{row.name}<br/>{row.status}</td>
              <td data-label="Vật lý">{shown(row.onHand)}</td><td data-label="Đang giữ">{shown(row.reserved)}</td>
              <td data-label="Cách ly">{shown(row.quarantine)}</td><td data-label="Khả dụng">{shown(row.available)}</td>
              <td data-label="Ngưỡng">{shown(row.minimum)} · {row.state === 'LOW' ? 'Tồn thấp' : row.state === 'OK' ? 'Đạt ngưỡng' : 'Cần đối soát'}</td>
              <td data-label="Nhập / Xuất / Ròng">{row.incoming} / {row.outgoing} / {row.net}</td>
              <td data-label="Đối soát">{row.ledgerMatches ? 'Khớp sổ' : 'Cần đối soát sổ'}<br/>Lũy kế ledger: {row.ledgerBalance}</td>
            </tr>)}</tbody>
          </table></div>}
        <p>Sổ không khớp có thể thiếu số dư đầu kỳ gốc; báo cáo không tự bổ sung hay điều chỉnh dữ liệu.</p>
        {!id && <Pager page={data.page} total={data.total} name="Phân trang SKU" change={p => changePage('page', p)}/>}
      </section>
      {id && <>
        <section className="management-section"><h2>Biến động trong kỳ</h2>
          {!data.movements?.length ? <p>Không có biến động trong kỳ.</p> : <div className="management-table-scroll"><table className="management-table feedback-table">
            <thead><tr><th>Thời điểm</th><th>Loại</th><th>Số lượng ±</th><th>Nguồn</th><th>ID serial</th></tr></thead>
            <tbody>{data.movements.map(m => <tr key={m.id}><td data-label="Thời điểm">{timestamp(m.at)}</td><td data-label="Loại">{m.type}</td>
              <td data-label="Số lượng ±">{m.quantity}</td><td data-label="Nguồn">{m.source} #{m.sourceId}</td><td data-label="ID serial">{m.vehicleUnitId ?? '—'}</td></tr>)}</tbody>
          </table></div>}
          <Pager page={data.movementPage ?? 1} total={data.movementTotal ?? 0} name="Phân trang biến động" change={p => changePage('movementPage', p)}/>
        </section>
        <section className="management-section"><h2>Số khung nội bộ</h2>
          <p>LOST, ALLOCATED đã xuất, DELIVERED, SUPPLIER_RETURNED và DISPOSED không thuộc tồn vật lý. Xe tìm lại ở QC_PENDING vẫn cách ly đến khi QC đạt.</p>
          <p>{data.unitStates?.map(s => `${s.status}: ${s.quantity}`).join(' · ')}</p>
          {data.serialMatches !== null && <p>{data.physicalUnits} serial vật lý · {data.serialMatches ? 'Khớp số tồn vật lý' : 'Cần đối soát số tồn và serial'}</p>}
          {!data.units?.length ? <p>SKU không có serial.</p> : <div className="management-table-scroll"><table className="management-table feedback-table">
            <thead><tr><th>ID</th><th>Số khung</th><th>Trạng thái</th><th>Thuộc tồn vật lý</th></tr></thead>
            <tbody>{data.units.map(u => <tr key={u.id}><td data-label="ID">{u.id}</td><td data-label="Số khung">{u.frame}</td>
              <td data-label="Trạng thái">{u.status}</td><td data-label="Thuộc tồn vật lý">{u.physical ? 'Có' : 'Không'}</td></tr>)}</tbody>
          </table></div>}
          <Pager page={data.unitPage ?? 1} total={data.unitTotal ?? 0} name="Phân trang số khung" change={p => changePage('unitPage', p)}/>
        </section>
      </>}
    </>}
  </main>;
}
