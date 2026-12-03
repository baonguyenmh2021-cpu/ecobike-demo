import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getDebt, type DebtDetail } from './debts.api';
import { formatVnd } from '../payments/payments.api';
import DebtSourcePanel from './DebtSourcePanel';

export default function DebtDetailPage() {
  const {id=''}=useParams();
  const [page,setPage]=useState(1);
  const [data,setData]=useState<DebtDetail|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;setLoading(true);setError('');setData(null);
    getDebt(id,page).then(value=>{if(active)setData(value)}).catch(cause=>{
      if(active)setError(cause instanceof Error?cause.message:'Không thể tải công nợ.');
    }).finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false};
  },[id,page]);
  return <main className="management-main">
    <Link to="/management/debts">← Danh sách công nợ</Link>
    <h1>Chi tiết công nợ #{id}</h1>
    {loading&&<p role="status">Đang tải công nợ…</p>}
    {error&&<p role="alert" className="form-error">{error}</p>}
    {data&&<>
      <section className="management-section"><h2>{data.partyName}</h2>
        <p>Chứng từ nguồn: {data.sourceType} #{data.sourceId}</p>
        <p>Hạn thanh toán: {data.dueAt?new Date(data.dueAt).toLocaleDateString('vi-VN'):'Chưa có hạn'}{data.overdue?' · Quá hạn':''}</p>
        <dl><dt>Tổng nghĩa vụ</dt><dd>{formatVnd(data.totalAmount)}</dd><dt>Đã thanh toán</dt><dd>{formatVnd(data.paidAmount)}</dd>
          <dt>Còn lại</dt><dd>{formatVnd(data.outstanding)}</dd><dt>Tổng từ sổ thanh toán</dt><dd>{formatVnd(data.ledgerPaid)}</dd></dl>
        {!data.ledgerConsistent&&<p role="alert" className="form-error">Sổ thanh toán hoặc bút toán tiền không khớp. Cần đối chiếu trước khi ghi thêm thanh toán.</p>}
      </section>
      <DebtSourcePanel key={id} id={id}/>
      <section className="management-section"><h2>Lịch sử thanh toán</h2>
        {data.payments.length===0?<p className="management-empty">Chưa có thanh toán trên trang này.</p>:
          <div className="management-table-scroll"><table className="management-table feedback-table">
            <thead><tr><th>Thời điểm</th><th>Số tiền</th><th>Người ghi nhận</th><th>Tài khoản</th><th>Bút toán tiền</th></tr></thead>
            <tbody>{data.payments.map(payment=><tr key={payment.id}>
              <td data-label="Thời điểm">{new Date(payment.paidAt).toLocaleString('vi-VN')}</td>
              <td data-label="Số tiền">{formatVnd(payment.amount)}</td><td data-label="Người ghi nhận">{payment.paidBy??'Không có dữ liệu'}</td>
              <td data-label="Tài khoản">{payment.cashAccount??'Chưa liên kết'}</td>
              <td data-label="Bút toán">{payment.cashTransactionId?`#${payment.cashTransactionId} · ${payment.cashStatus}`:'Chưa liên kết'}</td>
            </tr>)}</tbody></table></div>}
        {data.total>20&&<nav className="management-pagination" aria-label="Phân trang lịch sử thanh toán">
          <button disabled={page<=1} onClick={()=>setPage(page-1)}>Trang trước</button>
          <span>Trang {page} / {Math.ceil(data.total/20)}</span>
          <button disabled={page*20>=data.total} onClick={()=>setPage(page+1)}>Trang sau</button>
        </nav>}
      </section>
    </>}
  </main>;
}
