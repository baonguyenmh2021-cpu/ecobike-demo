import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listReservations, statusLabel, type ReservationRow } from './inventory.api';

export default function InventoryReservationsPage() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ total: number; reservations: ReservationRow[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    listReservations(page).then((result) => {
      if (active) { setData(result); setError(''); }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải phiếu giữ hàng.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page]);
  return <main className="management-main">
    <div className="management-title-row"><div><p className="eyebrow">Kho / Đơn online</p>
      <h1>Xuất hàng đã giữ</h1><p>Gán số khung cho xe và ghi nhận xuất kho theo từng dòng đơn đã xác nhận.</p></div>
      <span className="management-count">{data?.total ?? 0} dòng</span></div>
    <section className="management-section"><h2>Phiếu giữ hàng</h2>
      {loading && <p role="status">Đang tải phiếu giữ hàng…</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {!loading && data?.reservations.length === 0 &&
        <p className="management-empty">Chưa có đơn đã xác nhận cần xuất kho.</p>}
      {!loading && data && data.reservations.length > 0 &&
        <div className="management-table-scroll"><table className="management-table feedback-table">
          <thead><tr><th>Đơn</th><th>Sản phẩm</th><th>Số lượng</th><th>Giữ hàng</th><th>Thao tác</th></tr></thead>
          <tbody>{data.reservations.map((row) => <tr key={row.id}>
            <td data-label="Đơn"><strong>{row.orderCode}</strong><small>{statusLabel(row.orderStatus)}</small></td>
            <td data-label="Sản phẩm">{row.name}<small>{row.sku}</small></td>
            <td data-label="Số lượng">{row.quantity}</td>
            <td data-label="Giữ hàng">{statusLabel(row.status)}</td>
            <td data-label="Thao tác"><Link to={`/management/inventory/reservations/${row.id}`}>
              {row.status === 'HELD' ? 'Xuất hàng' : 'Xem phiếu'}</Link></td>
          </tr>)}</tbody></table></div>}
      {data && data.total > 20 && <nav className="management-pagination" aria-label="Phân trang phiếu giữ">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total / 20)}</span>
        <button disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Trang sau</button>
      </nav>}
    </section>
  </main>;
}
