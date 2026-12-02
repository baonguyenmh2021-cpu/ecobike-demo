import {useEffect,useState} from 'react';import {Link} from 'react-router-dom';
import {listApprovals,type ApprovalRow} from './approvals.api';import {purchaseMoney} from '../procurement/procurement.api';
export default function PurchaseApprovalsPage({large=false}:{large?:boolean}){
 const [page,setPage]=useState(1),[status,setStatus]=useState('SUBMITTED'),[retry,setRetry]=useState(0);
 const [data,setData]=useState<{total:number;requests:ApprovalRow[];managerLimit:string}|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 useEffect(()=>{let active=true;setLoading(true);setError('');setData(null);listApprovals(large,page,status).then(value=>{if(active)setData(value)}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không thể tải yêu cầu.');}).finally(()=>{if(active)setLoading(false)});return()=>{active=false};},[large,page,status,retry]);
 const base=large?'/management/large-purchase-approvals':'/management/purchase-approvals';
 return <main className="management-main"><h1>{large?'Duyệt đơn nhập giá trị lớn':'Duyệt đơn nhập thông thường'}</h1><p>Kiểm tra giá, phiên bản và ngân sách trước khi quyết định. Người lập và người trình không được tự duyệt.</p>
  {large&&<Link to="/management/purchase-budgets">Cấu hình ngân sách tháng</Link>}
  <section className="management-section"><div className="reconciliation-filters"><label htmlFor="approval-status">Trạng thái yêu cầu</label><select id="approval-status" value={status} onChange={e=>{setPage(1);setStatus(e.target.value)}}><option value="">Tất cả</option><option value="SUBMITTED">Chờ duyệt</option><option value="APPROVED">Đã duyệt</option><option value="REJECTED">Đã từ chối</option></select><button onClick={()=>setRetry(value=>value+1)}>Tải lại</button></div></section>
  {loading&&<p role="status">Đang tải yêu cầu…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
  {data&&<section className="management-section"><p>Hạn mức Quản lý: {purchaseMoney(data.managerLimit)}. {large?'Danh sách vượt hạn mức.':'Danh sách trong hạn mức, bao gồm đúng bằng hạn mức.'}</p><h2>Yêu cầu · {data.total}</h2>
   {!data.requests.length?<p>Chưa có yêu cầu phù hợp.</p>:<div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Đơn nhập</th><th>Nhà cung cấp</th><th>Số tiền trình</th><th>Người trình</th><th>Trạng thái</th></tr></thead><tbody>{data.requests.map(row=><tr key={row.id}><td data-label="Đơn nhập"><Link to={`${base}/${row.id}`}>{row.code}</Link></td><td data-label="Nhà cung cấp">{row.supplier}</td><td data-label="Số tiền trình">{purchaseMoney(row.amount)}</td><td data-label="Người trình">{row.requester}</td><td data-label="Trạng thái">{row.status==='SUBMITTED'?'Chờ duyệt':row.status==='APPROVED'?'Đã duyệt':row.status==='REJECTED'?'Đã từ chối':row.status}</td></tr>)}</tbody></table></div>}
   {data.total>20&&<nav className="management-pagination" aria-label="Phân trang yêu cầu duyệt"><button disabled={page<=1} onClick={()=>setPage(value=>value-1)}>Trang trước</button><span>Trang {page} / {Math.ceil(data.total/20)}</span><button disabled={page*20>=data.total} onClick={()=>setPage(value=>value+1)}>Trang sau</button></nav>}
  </section>}
 </main>;
}
