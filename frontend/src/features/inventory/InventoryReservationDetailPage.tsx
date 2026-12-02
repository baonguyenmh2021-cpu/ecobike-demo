import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { getReservation, getVehicleCandidates, issueReservation, statusLabel,
  type ReservationDetail, type VehicleCandidate } from './inventory.api';

export default function InventoryReservationDetailPage() {
  const { id = '' } = useParams();
  const session = useOutletContext<AuthSession>();
  const [detail, setDetail] = useState<ReservationDetail | null>(null);
  const [vehicles, setVehicles] = useState<VehicleCandidate[]>([]);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([getReservation(id), getVehicleCandidates(id)]).then(([row, candidates]) => {
      if (!active) return;
      setDetail(row); setVehicles(candidates.vehicles);
      setSelected(row.vehicleUnitId ?? ''); setError('');
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải phiếu giữ.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);
  async function issue() {
    if (!detail) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await issueReservation(id, detail.productKind === 'VEHICLE' ? selected : undefined,
        session.csrfToken);
      setDetail(await getReservation(id));
      setNotice(result.changed ? 'Đã ghi nhận xuất kho và cập nhật đơn.' : 'Phiếu này đã được xuất trước đó.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể xuất kho.');
    } finally { setBusy(false); }
  }
  return <main className="management-main">
    <Link className="management-back-link" to="/management/inventory/reservations">← Phiếu giữ hàng</Link>
    <div className="management-title-row"><div><p className="eyebrow">Kho / Xuất hàng</p>
      <h1>{detail?.orderCode ?? 'Chi tiết phiếu giữ'}</h1></div></div>
    {loading && <p role="status">Đang tải phiếu giữ…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status" className="form-success">{notice}</p>}
    {detail && <section className="management-section">
      <h2>{detail.name}</h2><p>SKU: {detail.sku} · Số lượng: {detail.quantity}</p>
      <p>Đơn: <strong>{statusLabel(detail.orderStatus)}</strong> · Phiếu: <strong>{statusLabel(detail.status)}</strong></p>
      {detail.productKind === 'VEHICLE' && detail.status === 'HELD' &&
        <div className="management-form"><label htmlFor="vehicle-unit">Số khung xe</label>
          <select id="vehicle-unit" value={selected} onChange={(event) => setSelected(event.target.value)}>
            <option value="">Chọn xe khả dụng</option>
            {vehicles.map((unit) => <option key={unit.id} value={unit.id}>
              {unit.frameNumber} ({statusLabel(unit.status)})</option>)}</select>
          {!vehicles.length && <p>Không có số khung khả dụng cho sản phẩm này.</p>}</div>}
      {detail.status === 'ISSUED' && <p>Đã xuất kho{detail.vehicleFrameNumber ?
        ` · Số khung ${detail.vehicleFrameNumber}` : ''}.</p>}
      {detail.status === 'HELD' && detail.orderStatus === 'CONFIRMED' &&
        <button className="primary-button" disabled={busy ||
          (detail.productKind === 'VEHICLE' && !selected)} onClick={() => void issue()}>
          {busy ? 'Đang xuất kho…' : 'Xác nhận xuất kho'}</button>}
    </section>}
  </main>;
}
