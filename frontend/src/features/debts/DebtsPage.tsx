import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { formatVnd } from '../payments/payments.api';
import { listDebts, payDebt, type Debt } from './debts.api';

export default function DebtsPage() {
  const session=useOutletContext<AuthSession>(); const [rows,setRows]=useState<Debt[]>([]); const [total,setTotal]=useState(0);
  const [page,setPage]=useState(1);
  const [party,setParty]=useState(''); const [overdue,setOverdue]=useState(''); const [loading,setLoading]=useState(true); const [error,setError]=useState('');
  useEffect(()=>{setLoading(true); listDebts(page,party,'',overdue).then(v=>{setRows(v.debts);setTotal(v.total);setError('')}).catch(e=>setError(e instanceof Error?e.message:'Không thể tải công nợ.')).finally(()=>setLoading(false))},[page,party,overdue]);
  const [paying,setPaying]=useState<string|null>(null); const [amount,setAmount]=useState(''); const [cash,setCash]=useState<'CASH'|'BANK'>('BANK');
  const pendingPayment = useRef<{ fingerprint: string; key: string } | null>(null);
  const submitting = useRef(false);
  async function pay(row:Debt){
    if (submitting.current) return;
    submitting.current=true; setError('');
    const fingerprint=JSON.stringify([row.id,amount,cash]);
    if (pendingPayment.current?.fingerprint!==fingerprint) pendingPayment.current={fingerprint,key:crypto.randomUUID()};
    try {
      await payDebt(row.id,amount,cash,session.csrfToken,pendingPayment.current.key);
      pendingPayment.current=null; setPaying(null); setAmount('');
      const v=await listDebts(page,party,'',overdue); setRows(v.debts); setTotal(v.total);
    } catch(e){setError(e instanceof Error?e.message:'Không thể ghi nhận thanh toán.')}
    finally {submitting.current=false;}
  }
  return <main className="management-main"><div className="management-title-row"><div><p className="eyebrow">Kế toán / Công nợ</p><h1>Quản lý công nợ</h1><p>Tổng hợp nghĩa vụ theo chứng từ nguồn, đối tác và số dư còn phải thu hoặc trả.</p></div><span className="management-count">{total} khoản</span></div>
    <section className="management-section"><div className="reconciliation-filters"><label>Đối tượng <select value={party} onChange={e=>{setPage(1);setParty(e.target.value)}}><option value="">Tất cả</option><option value="CUSTOMER">Khách hàng</option><option value="SUPPLIER">Nhà cung cấp</option></select></label><label>Quá hạn <select value={overdue} onChange={e=>{setPage(1);setOverdue(e.target.value)}}><option value="">Tất cả</option><option value="true">Quá hạn</option><option value="false">Chưa quá hạn</option></select></label></div>
      {loading&&<p role="status">Đang tải công nợ…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{!loading&&!error&&!rows.length&&<p className="management-empty">Chưa có khoản công nợ phù hợp.</p>}{!loading&&rows.length>0&&<div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Đối tượng</th><th>Nguồn</th><th>Hạn thanh toán</th><th>Tổng</th><th>Đã trả</th><th>Còn lại</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td data-label="Đối tượng"><Link to={`/management/debts/${row.id}`}>{row.partyName}</Link><small>#{row.partyId}</small></td><td data-label="Nguồn">{row.sourceType} #{row.sourceId}</td><td data-label="Hạn">{row.dueAt?new Date(row.dueAt).toLocaleDateString('vi-VN'):'—'}</td><td data-label="Tổng">{formatVnd(row.totalAmount)}</td><td data-label="Đã trả">{formatVnd(row.paidAmount)}</td><td data-label="Còn lại">{formatVnd(row.outstanding)}</td><td data-label="Trạng thái">{row.overdue?'Quá hạn':row.status}</td><td data-label="Thao tác">{session.permissions.includes('UC41')&&row.partyType==='SUPPLIER'&&['OPEN','PARTIALLY_PAID'].includes(row.status)&&Number(row.outstanding)>0&&<>{paying===row.id?<div><input aria-label="Số tiền thanh toán" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Số tiền"/><select aria-label="Tài khoản tiền" value={cash} onChange={e=>setCash(e.target.value as 'CASH'|'BANK')}><option value="BANK">BANK</option><option value="CASH">CASH</option></select><button type="button" onClick={()=>void pay(row)}>Xác nhận</button><button type="button" onClick={()=>setPaying(null)}>Hủy</button></div>:<button type="button" onClick={()=>{setPaying(row.id);setAmount(row.outstanding)}}>Thanh toán</button>}</>}</td></tr>)}</tbody></table></div>}{total>20&&<nav className="management-pagination" aria-label="Phân trang công nợ"><button disabled={loading||page<=1} onClick={()=>setPage(page-1)}>Trang trước</button><span>Trang {page} / {Math.ceil(total/20)}</span><button disabled={loading||page*20>=total} onClick={()=>setPage(page+1)}>Trang sau</button></nav>}</section></main>;
}
