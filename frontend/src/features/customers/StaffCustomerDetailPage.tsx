import { useEffect, useState, type FormEvent } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { getStaffCustomer, updateStaffCustomer, type StaffCustomer,
  type StaffCustomerInput } from './staff-customers.api';

export default function StaffCustomerDetailPage() {
  const session = useOutletContext<AuthSession>();
  const { id = '' } = useParams();
  const [customer, setCustomer] = useState<StaffCustomer | null>(null);
  const [form, setForm] = useState<StaffCustomerInput>({ fullName: '', phone: '', email: '', reason: '' });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    getStaffCustomer(id).then((value) => {
      if (!active) return;
      setCustomer(value); setForm({ fullName: value.fullName,
        phone: value.phone ?? '', email: value.email ?? '', reason: '' });
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải hồ sơ.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setNotice('');
    if (!form.phone.trim() && !form.email.trim()) {
      setError('Nhập số điện thoại hoặc email để liên hệ khách hàng.'); return;
    }
    setBusy(true);
    try {
      const value = await updateStaffCustomer(id, form, session.csrfToken);
      setCustomer(value); setForm({ ...form, reason: '' });
      setNotice('Hồ sơ khách tại quầy đã được cập nhật.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lưu hồ sơ.');
    } finally { setBusy(false); }
  }

  return <main className="management-main">
    <Link className="management-back-link" to="/management/customers">← Danh sách khách hàng</Link>
    <p className="eyebrow">Bán hàng / Khách hàng</p>
    <h1>Hồ sơ #{id}</h1>
    {loading && <p role="status">Đang tải hồ sơ…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status" className="form-success">{notice}</p>}
    {customer && <section className="management-section" aria-labelledby="customer-detail-title">
      <h2 id="customer-detail-title">{customer.fullName}</h2>
      <p><span className="management-tag">{customer.kind === 'GUEST' ? 'Khách tại quầy' : 'Có tài khoản'}</span></p>
      {customer.kind === 'ACCOUNT' ?
        <p>Địa chỉ liên hệ của tài khoản cần chủ tài khoản xác minh trước khi thay đổi.</p> :
        <form className="management-form" onSubmit={(event) => void save(event)}>
          <label htmlFor="staffName">Họ và tên</label>
          <input id="staffName" required maxLength={150} value={form.fullName}
            onChange={(event) => setForm({ ...form, fullName: event.target.value })} />
          <label htmlFor="staffPhone">Điện thoại</label>
          <input id="staffPhone" type="tel" maxLength={20} value={form.phone}
            onChange={(event) => setForm({ ...form, phone: event.target.value })} />
          <label htmlFor="staffEmail">Email</label>
          <input id="staffEmail" type="email" maxLength={254} value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })} />
          <label htmlFor="staffReason">Căn cứ cập nhật</label>
          <textarea id="staffReason" required minLength={10} maxLength={500} value={form.reason}
            onChange={(event) => setForm({ ...form, reason: event.target.value })} />
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Đang lưu…' : 'Lưu hồ sơ'}</button>
        </form>}
    </section>}
  </main>;
}
