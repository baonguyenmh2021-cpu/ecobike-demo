import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatVnd } from '../payments/payments.api';
import { listDebts, type Debt } from './debts.api';

export default function DebtsPage() {
  useOutletContext<AuthSession>(); const [rows,setRows]=useState<Debt[]>([]); const [total,setTotal]=useState(0);
  const [party,setParty]=useState(''); const [overdue,setOverdue]=useState(''); const [loading,setLoading]=useState(true); const [error,setError]=useState('');
  useEffect(()=>{setLoading(true); listDebts(1,party,'',overdue).then(v=>{setRows(v.debts);setTotal(v.total);setError('')}).catch(e=>setError(e instanceof Error?e.message:'Không thể tải công nợ.')).finally(()=>setLoading(false))},[party,overdue]);
  return <main className="management-main"><div className="management-title-row"><div><p className="eyebrow">Kế toán / Công nợ</p><h1>Quản lý công nợ</h1><p>Tổng hợp nghĩa vụ theo chứng từ nguồn, đối tác và số dư còn phải thu hoặc trả.</p></div><span className="management-count">{total} khoản</span></div>
    <section className="management-section"><div className="reconciliation-filters"><label>Đối tượng <select value={party} onChange={e=>setParty(e.target.value)}><option value="">Tất cả</option><option value="CUSTOMER">Khách hàng</option><option value="SUPPLIER">Nhà cung cấp</option></select></label><label>Quá hạn <select value={overdue} onChange={e=>setOverdue(e.target.value)}><option value="">Tất cả</option><option value="true">Quá hạn</option><option value="false">Chưa quá hạn</option></select></label></div>
      {loading&&<p role="status">Đang tải công nợ…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{!loading&&!error&&!rows.length&&<p className="management-empty">Chưa có khoản công nợ phù hợp.</p>}{!loading&&rows.length>0&&<div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Đối tượng</th><th>Nguồn</th><th>Hạn thanh toán</th><th>Tổng</th><th>Đã trả</th><th>Còn lại</th><th>Trạng thái</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td data-label="Đối tượng">{row.partyName}<small>#{row.partyId}</small></td><td data-label="Nguồn">{row.sourceType} #{row.sourceId}</td><td data-label="Hạn">{row.dueAt?new Date(row.dueAt).toLocaleDateString('vi-VN'):'—'}</td><td data-label="Tổng">{formatVnd(row.totalAmount)}</td><td data-label="Đã trả">{formatVnd(row.paidAmount)}</td><td data-label="Còn lại">{formatVnd(row.outstanding)}</td><td data-label="Trạng thái">{row.overdue?'Quá hạn':row.status}</td></tr>)}</tbody></table></div>}</section></main>;
}
