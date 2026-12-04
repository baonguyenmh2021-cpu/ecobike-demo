import {useEffect,useState} from 'react';
import {useSearchParams} from 'react-router-dom';
import {requestJson} from '../../services/http-client';
import './inventory-report.css';
export interface RevenueReport {
 at:string;from:string;to:string;channel:string;page:number;total:number;complete:boolean;
 viewDiagnostics?:{mismatchedSales:number};
 timing:{sales:number;returns:number};posting:{payments:number;refunds:number;orphans:number};
 summary:{channel:string;sales:string;returns:string;net:string;vat:string;shipping:string;collected:string;refunded:string;delivered:number;placed:number;issues:number}[];
 entries:{type:string;id:string;orderId:string;code:string;channel:string;at:string;amount:string|null;vat:string|null;valid:boolean}[];
}
const timestamp=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const money=(v:string|null)=>v===null?'Cần đối soát':v.replace(/\B(?=(\d{3})+(?!\d))/g,' ')+' VND';
const label:Record<string,string>={SALE:'Giao hoàn tất',RETURN:'Giảm trả thương mại',CASH_IN:'Thu tiền',CASH_OUT:'Hoàn tiền'};
export default function RevenueReportPage(){
 const [params,setParams]=useSearchParams(),query=params.toString();
 const [from,setFrom]=useState(params.get('from')??''),[to,setTo]=useState(params.get('to')??''),[channel,setChannel]=useState(params.get('channel')??'ALL');
 const [data,setData]=useState<RevenueReport|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0);
 useEffect(()=>{setFrom(params.get('from')??'');setTo(params.get('to')??'');setChannel(params.get('channel')??'ALL');},[query]);
 useEffect(()=>{let active=true;setData(null);setError('');setLoading(true);
  requestJson<RevenueReport>('/reports/revenue?'+query).then(d=>{if(active){setData(d);setFrom(d.from);setTo(d.to);}})
   .catch(e=>{if(active)setError(e instanceof Error?e.message:'Không thể tải báo cáo.');}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[query,retry]);
 function page(value:number){const q=new URLSearchParams(query);q.set('page',String(value));if(data){q.set('from',data.from);q.set('to',data.to);}setParams(q);}
 return <main className="management-main"><h1>Báo cáo doanh thu</h1>
  <p>Doanh thu hàng giao hoàn tất trước VAT, trừ giảm giá và giảm trả thương mại. Tiền thu và hoàn tiền được trình bày riêng.</p>
  <section className="management-section"><h2>Kỳ & kênh bán</h2>
   <form className="reconciliation-filters inventory-report-filters" onSubmit={e=>{e.preventDefault();const q=new URLSearchParams({channel});if(from)q.set('from',from);if(to)q.set('to',to);if(q.toString()===query)setRetry(v=>v+1);else setParams(q);}}>
    <label>Từ ngày<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
    <label>Đến ngày (không gồm)<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
    <label>Kênh bán<select value={channel} onChange={e=>setChannel(e.target.value)}><option value="ALL">Tất cả</option><option value="ONLINE">Online</option><option value="POS">Tại quầy</option></select></label>
    <button className="primary-button" type="submit">Xem doanh thu</button><button type="button" onClick={()=>setRetry(v=>v+1)}>Tải lại</button>
   </form><p>Kỳ [từ ngày, đến ngày), giờ Việt Nam. Mặc định tháng hiện tại. Phí giao hàng tách riêng khỏi doanh thu hàng.</p>
  </section>
  {loading&&<p role="status">Đang tổng hợp doanh thu…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
  {data&&<>
   <p>Chốt lúc {timestamp.format(new Date(data.at))} · {data.from} đến trước {data.to}</p>
   {!data.complete&&<section className="management-section" aria-label="Nguồn cần đối soát"><h2>Số liệu chưa đủ điều kiện chốt</h2>
    <p>Các tổng dưới đây chỉ gồm nguồn hợp lệ. Không xem là tổng doanh thu cuối cùng khi còn nguồn chưa đối soát.</p>
    <p>Thiếu ngày ghi nhận (toàn kênh đã chọn, chưa phân kỳ): {data.timing.sales} đơn giao / {data.timing.returns} giảm trả.</p>
    <p>Khoản thành công thiếu bút toán tiền: {data.posting.payments} thu / {data.posting.refunds} hoàn. Báo cáo không tự ghi bù.</p>
    {data.viewDiagnostics&&data.viewDiagnostics.mismatchedSales>0&&<p>{data.viewDiagnostics.mismatchedSales} sự kiện bán hàng cần đối chiếu giá trị lưu trong đơn.</p>}
    <p>Bút toán tiền trong kỳ chưa xác định được nguồn/kênh: {data.posting.orphans} (toàn cửa hàng).</p>
   </section>}
   <section className="management-section"><h2>Tổng hợp theo kênh</h2>
    <p>Đơn phát sinh tính theo ngày đặt; đơn giao tính theo ngày hoàn tất giao. Hoàn tiền không tự trừ doanh thu lần nữa.</p>
    <div className="management-table-scroll" role="region" aria-label="Tổng hợp doanh thu" tabIndex={0}><table className="management-table feedback-table inventory-report-stock-table"><thead><tr>{['Kênh / Đơn','Doanh thu hàng','Giảm trả','Thuần trước VAT','VAT ròng / Phí giao','Đã thu / Đã hoàn','Nguồn lỗi'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>
     {data.summary.map(s=><tr key={s.channel}><td data-label="Kênh / Đơn">{s.channel}<br/>{s.placed} đơn phát sinh / {s.delivered} đơn giao</td><td data-label="Doanh thu hàng">{money(s.sales)}</td><td data-label="Giảm trả">{money(s.returns)}</td><td data-label="Thuần trước VAT">{money(s.net)}</td><td data-label="VAT ròng / Phí giao">{money(s.vat)} / {money(s.shipping)}</td><td data-label="Đã thu / Đã hoàn">{money(s.collected)} / {money(s.refunded)}</td><td data-label="Nguồn lỗi">{s.issues}</td></tr>)}
    </tbody></table></div>
   </section>
   <section className="management-section"><h2>Nguồn trong kỳ · {data.total}</h2>
    {!data.entries.length?<p className="management-empty">Không có sự kiện phù hợp trong kỳ.</p>:<div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Sự kiện / Nguồn</th><th>Ngày giờ Việt Nam</th><th>Giá trị</th><th>VAT</th></tr></thead><tbody>
     {data.entries.map(e=><tr key={e.type+e.id}><td data-label="Sự kiện / Nguồn">{label[e.type]} #{e.id}<br/>{e.code} · {e.channel}</td><td data-label="Ngày giờ Việt Nam">{timestamp.format(new Date(e.at))}</td><td data-label="Giá trị">{money(e.amount)}{!e.valid&&' · Nguồn chưa hợp lệ'}</td><td data-label="VAT">{money(e.vat)}</td></tr>)}
    </tbody></table></div>}
    <nav className="management-pagination" aria-label="Phân trang doanh thu"><button disabled={data.page<=1} onClick={()=>page(data.page-1)}>Trang trước</button><span>Trang {data.page} / {Math.max(1,Math.ceil(data.total/20))}</span><button disabled={data.page*20>=data.total} onClick={()=>page(data.page+1)}>Trang sau</button></nav>
   </section>
   <p>Báo cáo quản trị nội bộ, chưa phải báo cáo thuế.</p>
  </>}
 </main>;
}
