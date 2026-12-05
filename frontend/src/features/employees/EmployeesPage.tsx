import {useEffect,useState} from 'react';
import {Link,useNavigate,useSearchParams,useOutletContext} from 'react-router-dom';
import type {AuthSession} from '../auth/auth.api';
import {employees,type EmployeeSummary} from './employees.api';
import EmployeeForm from './EmployeeForm';import './employees.css';
export default function EmployeesPage(){
 const session=useOutletContext<AuthSession>(),canManage=session?.sessionScope==='FULL'&&session.permissions.includes('UC46');
 const [params,setParams]=useSearchParams(),navigate=useNavigate(),query=params.toString();
 const [search,setSearch]=useState(params.get('q')??''),[status,setStatus]=useState(params.get('status')??''),[rows,setRows]=useState<EmployeeSummary[]>([]),[total,setTotal]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(''),[creating,setCreating]=useState(false),[retry,setRetry]=useState(0);
 const rawPage=params.get('page')??'1',page=/^[1-9]\d{0,5}$/.test(rawPage)?Number(rawPage):1;
 useEffect(()=>{let live=true;const q=new URLSearchParams(query);setSearch(q.get('q')??'');setStatus(q.get('status')??'');setRows([]);setLoading(true);setError('');
  if(!canManage){setLoading(false);setError('Bạn không có quyền quản lý nhân viên.');return;}
  // Reject malformed URL filters instead of silently replacing them.
  const valid=!Array.from(q.keys()).some(k=>!['q','status','page'].includes(k)||q.getAll(k).length!==1)&&/^[1-9]\d{0,5}$/.test(q.get('page')??'1');
  (valid?employees(q.get('q')??'',q.get('status')??'',Number(q.get('page')??1)):Promise.reject(new Error('Bộ lọc nhân viên không hợp lệ.'))).then(r=>{if(live){setRows(r.rows);setTotal(r.total);}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Không tải được nhân viên.');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};
 },[query,retry,canManage]);
 return <main className="management-main employee-page"><h1>Nhân viên</h1><p>Hồ sơ làm việc và tài khoản đăng nhập được quản lý riêng. Không thay đổi vai trò hoặc mật khẩu tại đây.</p>
  {canManage&&<div className="employee-actions"><button type="button" className="primary-button" onClick={()=>setCreating(v=>!v)}>{creating?'Đóng tạo hồ sơ':'Thêm hồ sơ nhân viên'}</button><button type="button" className="primary-button" disabled={loading} onClick={()=>setRetry(v=>v+1)}>Tải lại danh sách</button></div>}
  {creating&&canManage&&<section className="management-section"><h2>Hồ sơ mới</h2><EmployeeForm onSaved={r=>navigate('/management/employees/'+r.id)}/></section>}
  <section className="management-section"><h2>Danh sách nhân viên</h2><form className="reconciliation-filters" onSubmit={e=>{e.preventDefault();setParams({q:search.trim(),status});}}><label>Tìm mã, tài khoản hoặc bộ phận<input value={search} maxLength={100} onChange={e=>setSearch(e.target.value)}/></label><label>Lọc trạng thái<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Tất cả</option><option value="ACTIVE">Đang làm việc</option><option value="INACTIVE">Ngừng làm việc</option></select></label><button className="primary-button">Lọc nhân viên</button></form>
   {loading&&<p role="status">Đang tải nhân viên…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{!loading&&!error&&!rows.length&&<p>Không có nhân viên phù hợp.</p>}
   {!loading&&!error&&rows.length>0&&<div className="management-table-scroll" role="region" aria-label="Hồ sơ nhân viên" tabIndex={0}><table className="management-table feedback-table"><thead><tr><th>Mã</th><th>Tài khoản</th><th>Bộ phận</th><th>Làm việc / tài khoản</th><th>Hồ sơ</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td data-label="Mã">{r.employeeCode}</td><td data-label="Tài khoản">{r.username}</td><td data-label="Bộ phận">{r.department??'Chưa ghi nhận'}</td><td data-label="Làm việc / tài khoản">{r.status==='ACTIVE'?'Đang làm việc':r.status==='INACTIVE'?'Ngừng làm việc':r.status} / {r.accountStatus}{r.accountLockPending&&<p>Cần Admin kiểm tra khóa tài khoản.</p>}</td><td data-label="Hồ sơ"><Link to={'/management/employees/'+r.id}>Xem {r.employeeCode}</Link></td></tr>)}</tbody></table></div>}
   {!loading&&!error&&<nav className="management-pagination" aria-label="Phân trang nhân viên"><button type="button" disabled={page<=1} onClick={()=>setParams({q:params.get('q')??'',status:params.get('status')??'',page:String(page-1)})}>Trang trước</button><span>Trang {page} · {total} nhân viên</span><button type="button" disabled={page*20>=total} onClick={()=>setParams({q:params.get('q')??'',status:params.get('status')??'',page:String(page+1)})}>Trang sau</button></nav>}
  </section></main>;
}
