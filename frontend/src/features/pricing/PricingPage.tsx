import {useEffect,useState,type FormEvent} from 'react';import {Link,useSearchParams} from 'react-router-dom';import {pricingList} from './pricing.api';import {formatVnd} from '../payments/payments.api';
import '../product-drafts/product-drafts.css';
const typeLabel='Loại yêu cầu';
const proposalType=(value:string)=>value==='PRODUCT_WARRANTY_CHANGE'?'Đổi bảo hành SKU đang bán':value==='PRODUCT_PRICE_CHANGE'?'Đổi giá SKU đang bán':'Kích hoạt SKU mới';
export default function PricingPage(){
 const [params,setParams]=useSearchParams(),status=params.get('status')??'SUBMITTED',raw=params.get('page')??'1',page=/^[1-9]\d{0,5}$/.test(raw)?Number(raw):1;
 const [filter,setFilter]=useState(status),[data,setData]=useState<Awaited<ReturnType<typeof pricingList>>|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{let active=true;setData(null);setError('');pricingList(status,page).then(v=>{if(active)setData(v)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Không tải được đề xuất.')});return()=>{active=false}},[status,page,retry]);
 function search(e:FormEvent){e.preventDefault();setParams({status:filter})}
 return <main className="management-main product-draft-page"><h1>Giá và gói kích hoạt SKU</h1><p>Chủ cửa hàng duyệt toàn bộ dữ liệu kỹ thuật, ảnh, giá và bảo hành. Duyệt chỉ lập lịch; SKU mới chỉ công khai sau khi áp dụng thành công. SKU đang bán tiếp tục ACTIVE; giá hoặc bảo hành chỉ đổi khi lịch tương ứng được áp dụng đúng hạn.</p>
 <form className="reconciliation-filters" onSubmit={search}><label>Trạng thái đề xuất<select value={filter} onChange={e=>setFilter(e.target.value)}>{[['SUBMITTED','Chờ duyệt'],['APPROVED','Đã duyệt'],['REJECTED','Đã từ chối'],['','Tất cả']].map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label><button>Lọc đề xuất</button></form>
 {error?<p role="alert" className="form-error">{error} <button onClick={()=>setRetry(v=>v+1)}>Thử tải lại đề xuất</button></p>:!data?<p role="status">Đang tải đề xuất…</p>:<>{!data.requests.length?<p>Chưa có đề xuất phù hợp.</p>:<div className="management-table-scroll"><table className="management-table"><thead><tr><th>SKU</th><th>{typeLabel}</th><th>Sản phẩm</th><th>Giá trong gói</th><th>Trạng thái</th><th>Hồ sơ</th></tr></thead><tbody>{data.requests.map(r=><tr key={r.id}><td>{r.sku}</td><td>{proposalType(r.approvalType)}</td><td>{r.name}</td><td className="pricing-price">{formatVnd(r.amount)}</td><td className="pricing-state">{r.status}</td><td><Link to={`/management/pricing/${r.id}`}>Xem đề xuất {r.id}</Link></td></tr>)}</tbody></table></div>}
 <nav className="management-pagination" aria-label="Phân trang đề xuất giá"><button disabled={page<=1} onClick={()=>setParams({status,page:String(page-1)})}>Trang trước</button><span>Trang {page} · {data.total} đề xuất</span><button disabled={page*20>=data.total} onClick={()=>setParams({status,page:String(page+1)})}>Trang sau</button></nav></>}
 </main>;
}
