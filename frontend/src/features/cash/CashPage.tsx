import { useEffect,useState } from 'react';
import { Link } from 'react-router-dom';
import { getCash,type CashLedger } from './cash.api';
import { formatVnd } from '../payments/payments.api';

export default function CashPage() {
  const [page,setPage]=useState(1),[account,setAccount]=useState(''),[direction,setDirection]=useState('');
  const [from,setFrom]=useState(''),[to,setTo]=useState('');
  const [data,setData]=useState<CashLedger|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;setLoading(true);setError('');setData(null);
    getCash(page,account,direction,from,to).then(value=>{if(active)setData(value)}).catch(cause=>{
      if(active)setError(cause instanceof Error?cause.message:'Không thể tải sổ quỹ.');
    }).finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false};
  },[page,account,direction,from,to]);
  return <main className="management-main"><h1>Sổ thu chi</h1>
    <p>Dòng tiền theo chứng từ nguồn. Tổng dưới đây áp dụng cho bộ lọc, không phải doanh thu hay số dư tài khoản.</p>
    <section className="management-section"><div className="reconciliation-filters">
      <label>Tài khoản <select value={account} onChange={e=>{setPage(1);setAccount(e.target.value)}}><option value="">Tất cả</option><option value="BANK">Ngân hàng</option><option value="CASH">Tiền mặt</option></select></label>
      <label>Loại thu chi <select value={direction} onChange={e=>{setPage(1);setDirection(e.target.value)}}><option value="">Tất cả</option><option value="IN">Thu</option><option value="OUT">Chi</option></select></label>
      <label>Từ ngày <input type="date" value={from} onChange={e=>{setPage(1);setFrom(e.target.value)}}/></label>
      <label>Đến ngày (không gồm) <input type="date" value={to} onChange={e=>{setPage(1);setTo(e.target.value)}}/></label>
    </div></section>
    {loading&&<p role="status">Đang tải sổ thu chi…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
    {data&&<><section className="management-section"><h2>Tổng các bút toán đã ghi sổ</h2>
      <dl><dt>Tiền thu</dt><dd>{formatVnd(data.inflow)}</dd><dt>Tiền chi</dt><dd>{formatVnd(data.outflow)}</dd><dt>Chênh lệch thu − chi</dt><dd>{formatVnd(data.net)}</dd></dl>
    </section><section className="management-section"><h2>Chứng từ tiền · {data.total} dòng</h2>
      {!data.entries.length?<p className="management-empty">Chưa có bút toán phù hợp.</p>:<div className="management-table-scroll"><table className="management-table feedback-table">
        <thead><tr><th>Thời điểm</th><th>Loại</th><th>Số tiền</th><th>Tài khoản</th><th>Nguồn</th><th>Trạng thái</th><th>Người ghi nhận</th></tr></thead>
        <tbody>{data.entries.map(row=><tr key={row.id}>
          <td data-label="Thời điểm">{new Date(row.occurredAt).toLocaleString('vi-VN')}</td><td data-label="Loại">{row.direction==='IN'?'Thu':'Chi'}</td>
          <td data-label="Số tiền">{formatVnd(row.amount)}</td><td data-label="Tài khoản">{row.account}</td>
          <td data-label="Nguồn">{row.sourceType} #{row.sourceId}{row.reversalOfId&&<span> · Đảo #{row.reversalOfId}</span>}</td>
          <td data-label="Trạng thái">{row.status}</td><td data-label="Người ghi nhận">{row.createdBy??'Không có dữ liệu'}</td>
        </tr>)}</tbody></table></div>}
      {data.total>20&&<nav className="management-pagination" aria-label="Phân trang sổ quỹ"><button disabled={page<=1} onClick={()=>setPage(page-1)}>Trang trước</button>
        <span>Trang {page} / {Math.ceil(data.total/20)}</span><button disabled={page*20>=data.total} onClick={()=>setPage(page+1)}>Trang sau</button></nav>}
    </section><Link to="/management/debts">Xem công nợ theo đối tác</Link></>}
  </main>;
}
