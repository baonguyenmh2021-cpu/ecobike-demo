import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {purchaseList,purchaseMoney,purchaseStatuses,type PurchaseOrder} from './procurement.api';
export default function PurchaseOrdersPage(){
  const [page,setPage]=useState(1),[status,setStatus]=useState(''),[retry,setRetry]=useState(0);
  const [data,setData]=useState<{total:number;orders:PurchaseOrder[]}|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  useEffect(()=>{let active=true;setLoading(true);setError('');setData(null);
    purchaseList(page,status).then(value=>{if(active)setData(value)}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không thể tải đơn nhập.');}).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[page,status,retry]);
  return <main className="management-main"><h1>Đơn đặt hàng nhập</h1><p>Lưu giá nhập khi lập đơn. Đơn trình duyệt chưa được gửi nhà cung cấp.</p>
    <Link to="/management/purchase-orders/new">Lập đơn nhập</Link>
    <section className="management-section"><div className="reconciliation-filters"><label htmlFor="po-status">Trạng thái đơn nhập</label>
      <select id="po-status" value={status} onChange={e=>{setPage(1);setStatus(e.target.value)}}><option value="">Tất cả</option>{Object.entries(purchaseStatuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
      <button onClick={()=>setRetry(value=>value+1)}>Tải lại</button></div></section>
    {loading&&<p role="status">Đang tải đơn nhập…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
    {data&&<section className="management-section"><h2>Danh sách · {data.total} đơn</h2>
      {!data.orders.length?<p>Chưa có đơn phù hợp.</p>:<div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Mã đơn</th><th>Nhà cung cấp</th><th>Tổng dự kiến</th><th>Trạng thái</th><th>Thời điểm lập</th></tr></thead>
        <tbody>{data.orders.map(row=><tr key={row.id}><td data-label="Mã đơn"><Link to={`/management/purchase-orders/${row.id}`}>{row.code}</Link></td><td data-label="Nhà cung cấp">{row.supplier}</td><td data-label="Tổng dự kiến">{purchaseMoney(row.total)}</td><td data-label="Trạng thái">{purchaseStatuses[row.status]??row.status}</td><td data-label="Thời điểm lập">{new Date(row.createdAt).toLocaleString('vi-VN')}</td></tr>)}</tbody></table></div>}
      {data.total>20&&<nav className="management-pagination" aria-label="Phân trang đơn nhập"><button disabled={page<=1} onClick={()=>setPage(value=>value-1)}>Trang trước</button><span>Trang {page} / {Math.ceil(data.total/20)}</span><button disabled={page*20>=data.total} onClick={()=>setPage(value=>value+1)}>Trang sau</button></nav>}
    </section>}
  </main>;
}
