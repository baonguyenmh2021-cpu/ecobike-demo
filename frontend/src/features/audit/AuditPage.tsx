import {useEffect,useState,type FormEvent} from 'react';
import {useOutletContext,useSearchParams} from 'react-router-dom';
import type {AuthSession} from '../auth/auth.api';
import {auditLogs,type AuditResult} from './audit.api';
import './audit.css';

const fields=['actor','action','entity','entityId','from','to','limit'] as const;
const blank={actor:'',action:'',entity:'',entityId:'',from:'',to:'',limit:'20'};
function draft(q:URLSearchParams){return Object.fromEntries(fields.map(k=>[k,q.get(k)??blank[k]])) as typeof blank;}
const time=(value:string)=>new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(value));
function actionName(value:string|null){return value===null?'Đã che tên hành động':value.split('_').map((part,i,all)=><span key={i}>{part}{i<all.length-1&&<>_<wbr/></>}</span>);}
export default function AuditPage(){
 const session=useOutletContext<AuthSession>(),canRead=session?.sessionScope==='FULL'&&session.permissions.includes('UC64');
 const [params,setParams]=useSearchParams(),query=params.toString(),[form,setForm]=useState(()=>draft(params));
 const [data,setData]=useState<AuditResult|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{let live=true;const q=new URLSearchParams(query);setForm(draft(q));setData(null);setLoading(true);setError('');
  if(!canRead){setLoading(false);setError('Bạn không có quyền đọc nhật ký hệ thống.');return;}
  const valid=!Array.from(q.keys()).some(k=>![...fields,'page'].includes(k as typeof fields[number])||q.getAll(k).length!==1);
  (valid?auditLogs(q):Promise.reject(new Error('Tham số nhật ký không hợp lệ.'))).then(r=>{if(live)setData(r);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Không tải được nhật ký.');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};
 },[query,retry,canRead]);
 function change(key:typeof fields[number],value:string){setForm(v=>({...v,[key]:value}));}
 function submit(e:FormEvent){e.preventDefault();const q=new URLSearchParams();for(const k of fields)if(form[k])q.set(k,form[k]);setParams(q);}
 function page(n:number){const q=new URLSearchParams(query);q.set('page',String(n));if(data){q.set('from',data.filters.from);q.set('to',data.filters.to);}setParams(q);}
 return <main className="management-main audit-page"><h1>Nhật ký hệ thống</h1><p>Nhật ký chỉ đọc. Nội dung trước/sau và thông tin nhạy cảm không được trả về trên màn hình này.</p>
  {canRead&&<div className="audit-actions"><button type="button" className="primary-button" disabled={loading} onClick={()=>setRetry(v=>v+1)}>Tải lại nhật ký</button></div>}
  <section className="management-section"><h2>Lọc nhật ký</h2><form className="audit-filters" onSubmit={submit}>
   <label>ID người thực hiện<input inputMode="numeric" maxLength={19} value={form.actor} onChange={e=>change('actor',e.target.value)}/></label>
   <label>Hành động<select aria-label="Hành động" value={form.action} onChange={e=>change('action',e.target.value)}><option value="">Tất cả</option>{form.action&&!data?.options.actions.includes(form.action)&&<option value={form.action}>{form.action}</option>}{data?.options.actions.map(a=><option key={a}>{a}</option>)}</select></label>
   <label>Loại đối tượng<select aria-label="Loại đối tượng" value={form.entity} onChange={e=>{setForm(v=>({...v,entity:e.target.value,entityId:''}));}}><option value="">Tất cả</option>{form.entity&&!data?.options.entities.includes(form.entity)&&<option value={form.entity}>{form.entity}</option>}{data?.options.entities.map(a=><option key={a}>{a}</option>)}</select></label>
   <label>ID đối tượng<input inputMode="numeric" maxLength={19} value={form.entityId} onChange={e=>change('entityId',e.target.value)}/></label>
   <label>Từ ngày (gồm)<input type="date" value={form.from} onChange={e=>change('from',e.target.value)}/></label>
   <label>Đến ngày (không gồm)<input type="date" value={form.to} onChange={e=>change('to',e.target.value)}/></label>
   <label>Số dòng mỗi trang<select aria-label="Số dòng mỗi trang" value={form.limit} onChange={e=>change('limit',e.target.value)}><option>20</option><option>50</option><option>100</option></select></label>
   <button className="primary-button">Lọc nhật ký</button><button type="button" className="primary-button" onClick={()=>{setParams({});setRetry(v=>v+1);}}>Xóa bộ lọc</button>
  </form><p>Ngày theo Asia/Ho_Chi_Minh. Để trống cả hai ngày: tháng hiện tại; nếu chọn ngày, cần chọn đủ cả cặp.</p></section>
  {loading&&<p role="status">Đang tải nhật ký…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
  {data&&!loading&&<section className="management-section"><h2>Kết quả nhật ký</h2><p>Ảnh đọc lúc {time(data.asOf)} · kỳ {data.filters.from} đến trước {data.filters.to} · {data.total} bản ghi</p><p>Tên hành động/đối tượng chưa được duyệt sẽ được che. Bản ghi gốc và ID được giữ nguyên.</p>
   {!data.rows.length?<p>Không có nhật ký phù hợp.</p>:<div className="management-table-scroll" role="region" aria-label="Nhật ký chỉ đọc" tabIndex={0}><table className="management-table audit-table"><thead><tr><th>ID / Thời điểm</th><th>Người thực hiện</th><th>Hành động</th><th>Đối tượng</th><th>Phạm vi hiển thị</th></tr></thead><tbody>{data.rows.map(r=><tr key={r.id}><td data-label="ID / Thời điểm"><span>#{r.id}</span><br/><time dateTime={r.occurredAt}>{time(r.occurredAt)}</time></td><td data-label="Người thực hiện">{r.actorId?'ID '+r.actorId:'Không ghi nhận người dùng'}</td><td data-label="Hành động">{actionName(r.action)}</td><td data-label="Đối tượng">{r.entity??(r.metadataRedacted?'Đã che loại đối tượng':'Không ghi nhận đối tượng')}{r.entityId?' · #'+r.entityId:''}</td><td data-label="Phạm vi hiển thị">{r.payloadHidden?'Có payload được bảo vệ':'Chỉ metadata'}{r.metadataRedacted&&<p>Metadata đã che</p>}</td></tr>)}</tbody></table></div>}
   <nav className="management-pagination" aria-label="Phân trang nhật ký"><button type="button" disabled={data.filters.page<=1} onClick={()=>page(data.filters.page-1)}>Trang trước</button><span>Trang {data.filters.page} · {data.total} bản ghi</span><button type="button" disabled={data.filters.page*data.filters.limit>=data.total} onClick={()=>page(data.filters.page+1)}>Trang sau</button></nav>
  </section>}
 </main>;
}
