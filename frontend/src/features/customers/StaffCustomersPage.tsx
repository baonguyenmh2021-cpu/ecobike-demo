import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { createStaffCustomer, listStaffCustomers, type StaffCustomerInput,
  type StaffCustomer } from './staff-customers.api';

const emptyInput: StaffCustomerInput = { fullName: '', phone: '', email: '', reason: '' };

export default function StaffCustomersPage() {
  const session = useOutletContext<AuthSession>();
  const [items, setItems] = useState<StaffCustomer[]>([]);
  const [meta, setMeta] = useState({ page: 1, totalItems: 0, totalPages: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<StaffCustomerInput>(emptyInput);
  const createKey = useRef<string | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    listStaffCustomers(page, query).then((result) => {
      if (!active) return;
      setItems(result.items); setMeta(result.meta); setError('');
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải khách hàng.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, query, reload]);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setPage(1); setQuery(search.trim());
  }

  async function createGuest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setNotice('');
    if (!form.phone.trim() && !form.email.trim()) {
      setError('Nhập số điện thoại hoặc email để liên hệ khách hàng.'); return;
    }
    setBusy(true);
    try {
      createKey.current ??= crypto.randomUUID();
      const created = await createStaffCustomer(form, session.csrfToken, createKey.current);
      createKey.current = null;
      setForm(emptyInput); setPage(1); setReload((value) => value + 1);
      setNotice(`Đã tạo hồ sơ khách tại quầy #${created.id}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể tạo hồ sơ.');
    } finally { setBusy(false); }
  }

  function changeForm(changes: Partial<StaffCustomerInput>) {
    createKey.current = null;
    setForm((current) => ({ ...current, ...changes }));
  }

  return <main className="management-main">
    <div className="management-title-row">
      <div><p className="eyebrow">Bán hàng / Khách hàng</p>
        <h1>Hồ sơ khách hàng</h1>
        <p>Tra cứu thông tin cần thiết và tạo hồ sơ khách tại quầy.</p></div>
      <span className="management-count">{meta.totalItems} hồ sơ</span>
    </div>
    {notice && <p role="status" className="form-success">{notice}</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    <section className="management-section" aria-labelledby="customer-list-title">
      <div className="management-section-head">
        <h2 id="customer-list-title">Danh sách khách hàng</h2>
        <form className="management-search" onSubmit={submitSearch} role="search">
          <label htmlFor="customerSearch">Tìm khách hàng</label>
          <div><input id="customerSearch" value={search} maxLength={120}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tên, điện thoại hoặc email" />
            <button type="submit">Tìm</button></div>
        </form>
      </div>
      {loading ? <p role="status">Đang tải danh sách…</p> :
        items.length === 0 ? <div className="management-empty">Không có hồ sơ phù hợp. Hãy đổi từ khóa hoặc tạo hồ sơ mới.</div> :
          <div className="management-table-scroll"><table className="management-table">
            <thead><tr><th scope="col">Khách hàng</th><th scope="col">Liên hệ</th>
              <th scope="col">Loại hồ sơ</th><th scope="col">Thao tác</th></tr></thead>
            <tbody>{items.map((item) => <tr key={item.id}>
              <td><strong>{item.fullName}</strong><small>#{item.id}</small></td>
              <td>{item.phone ?? '—'}<small>{item.email ?? 'Chưa có email'}</small></td>
              <td><span className="management-tag">{item.kind === 'GUEST' ? 'Khách tại quầy' : 'Có tài khoản'}</span></td>
              <td><Link to={`/management/customers/${item.id}`}>Xem hồ sơ</Link></td>
            </tr>)}</tbody>
          </table></div>}
      <div className="management-pagination">
        <button type="button" disabled={page <= 1 || loading}
          onClick={() => { setLoading(true); setPage((value) => value - 1); }}>Trang trước</button>
        <span>Trang {meta.page} / {Math.max(meta.totalPages, 1)}</span>
        <button type="button" disabled={page >= meta.totalPages || loading}
          onClick={() => { setLoading(true); setPage((value) => value + 1); }}>Trang sau</button>
      </div>
    </section>
    <section className="management-section" aria-labelledby="create-guest-title">
      <h2 id="create-guest-title">Tạo khách tại quầy</h2>
      <p>Hồ sơ này không tạo tài khoản đăng nhập và không gộp theo số điện thoại chưa xác minh.</p>
      <form className="management-form" onSubmit={(event) => void createGuest(event)}>
        <label htmlFor="guestName">Họ và tên</label>
        <input id="guestName" required maxLength={150} value={form.fullName}
          onChange={(event) => changeForm({ fullName: event.target.value })} />
        <label htmlFor="guestPhone">Điện thoại</label>
        <input id="guestPhone" type="tel" maxLength={20} value={form.phone}
          onChange={(event) => changeForm({ phone: event.target.value })} />
        <label htmlFor="guestEmail">Email</label>
        <input id="guestEmail" type="email" maxLength={254} value={form.email}
          onChange={(event) => changeForm({ email: event.target.value })} />
        <label htmlFor="guestReason">Căn cứ tạo hồ sơ</label>
        <textarea id="guestReason" required minLength={10} maxLength={500} value={form.reason}
          onChange={(event) => changeForm({ reason: event.target.value })} />
        <button className="primary-button" disabled={busy} type="submit">
          {busy ? 'Đang lưu…' : 'Tạo hồ sơ'}</button>
      </form>
    </section>
  </main>;
}
