import {useEffect,useState} from 'react';
import {Link,useOutletContext,useSearchParams} from 'react-router-dom';
import type {AuthSession} from '../auth/auth.api';
import {accounts,type AccountSummary} from './users.api';
import '../employees/employees.css';
import './users.css';

export default function UsersPage(){
 const session=useOutletContext<AuthSession>(),canRead=session?.sessionScope==='FULL'&&session.permissions.includes('UC62');
 const [params,setParams]=useSearchParams(),query=params.toString();
 const [search,setSearch]=useState(params.get('q')??''),[status,setStatus]=useState(params.get('status')??'');
 const [rows,setRows]=useState<AccountSummary[]>([]),[total,setTotal]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const page=Number(params.get('page')??1);
 useEffect(()=>{let live=true;const q=new URLSearchParams(query);setSearch(q.get('q')??'');setStatus(q.get('status')??'');setRows([]);setLoading(true);setError('');
  if(!canRead){setLoading(false);setError('Bạn không có quyền quản lý trạng thái tài khoản.');return;}
  const valid=!Array.from(q.keys()).some(k=>!['q','status','page'].includes(k)||q.getAll(k).length!==1)&&/^[1-9]\d{0,5}$/.test(q.get('page')??'1');
  (valid?accounts(q.get('q')??'',q.get('status')??'',Number(q.get('page')??1)):Promise.reject(new Error('Bộ lọc tài khoản không hợp lệ.'))).then(r=>{if(live){setRows(r.rows);setTotal(r.total);}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Không tải được tài khoản.');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};
 },[query,retry,canRead]);
 return <main className="management-main employee-page admin-users-page"><h1>Trạng thái tài khoản</h1><p>Quản trị viên khóa hoặc mở tài khoản có lý do. Mở khóa không khôi phục phiên đăng nhập cũ.</p>
  {canRead&&<div className="employee-actions"><button type="button" className="primary-button" disabled={loading} onClick={()=>setRetry(v=>v+1)}>Tải lại tài khoản</button></div>}
  <section className="management-section"><h2>Danh sách tài khoản</h2><form className="reconciliation-filters" onSubmit={e=>{e.preventDefault();setParams({q:search.trim(),status});}}><label>Tìm tài khoản hoặc mã nhân viên<input maxLength={100} value={search} onChange={e=>setSearch(e.target.value)}/></label><label>Lọc trạng thái tài khoản<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Tất cả</option><option value="ACTIVE">ACTIVE</option><option value="LOCKED">LOCKED</option><option value="PENDING_VERIFICATION">Chờ xác minh</option></select></label><button className="primary-button">Lọc tài khoản</button></form>
   {loading&&<p role="status">Đang tải tài khoản…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{!loading&&!error&&!rows.length&&<p>Không có tài khoản phù hợp.</p>}
   {!loading&&!error&&rows.length>0&&<div className="management-table-scroll" role="region" aria-label="Tài khoản hệ thống" tabIndex={0}><table className="management-table feedback-table"><thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Hồ sơ làm việc</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td data-label="Tài khoản">{r.username}</td><td data-label="Vai trò">{r.role}</td><td data-label="Hồ sơ làm việc">{r.employeeCode??'Chưa có hồ sơ'}{r.workingStatus?' · '+r.workingStatus:''}</td><td data-label="Trạng thái">{r.status}{r.workingStatus==='INACTIVE'&&r.status==='ACTIVE'&&<p>Cần kiểm tra khóa tài khoản khi đã ngừng làm việc.</p>}</td><td data-label="Thao tác"><Link to={'/management/users/'+r.id}>Xem {r.username}</Link></td></tr>)}</tbody></table></div>}
   {!loading&&!error&&<nav className="management-pagination" aria-label="Phân trang tài khoản hệ thống"><button type="button" disabled={page<=1} onClick={()=>setParams({q:params.get('q')??'',status:params.get('status')??'',page:String(page-1)})}>Trang trước</button><span>Trang {page} · {total} tài khoản</span><button type="button" disabled={page*20>=total} onClick={()=>setParams({q:params.get('q')??'',status:params.get('status')??'',page:String(page+1)})}>Trang sau</button></nav>}
  </section></main>;
}
