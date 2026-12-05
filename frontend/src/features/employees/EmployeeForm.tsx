import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useOutletContext} from 'react-router-dom';
import type {AuthSession} from '../auth/auth.api';
import {candidates,saveEmployee,type Candidate,type Employee} from './employees.api';
export default function EmployeeForm({record,onSaved,onEditing}:{record?:Employee;onSaved:(e:Employee)=>void;onEditing?:()=>void}){
 const session=useOutletContext<AuthSession>();
 const [code,setCode]=useState(record?.employeeCode??''),[department,setDepartment]=useState(record?.department??''),[status,setStatus]=useState(record?(['ACTIVE','INACTIVE'].includes(record.status)?record.status:''):'ACTIVE'),[reason,setReason]=useState('');
 const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[page,setPage]=useState(1),[options,setOptions]=useState<Candidate[]>([]),[total,setTotal]=useState(0),[selected,setSelected]=useState<Candidate|null>(null),[finding,setFinding]=useState(!record),[candidateError,setCandidateError]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[candidateRetry,setCandidateRetry]=useState(0);
 const operation=useRef<{body:string;key:string}|null>(null),active=useRef(true),controller=useRef<AbortController|null>(null);
 useEffect(()=>{active.current=true;return()=>{active.current=false;controller.current?.abort();};},[]);
 useEffect(()=>{if(record)return;let live=true;setFinding(true);setCandidateError('');setOptions([]);candidates(query,page).then(r=>{if(live){setOptions(r.rows);setTotal(r.total);}}).catch(e=>{if(live)setCandidateError(e instanceof Error?e.message:'Không tải được tài khoản.');}).finally(()=>{if(live)setFinding(false);});return()=>{live=false;};},[record,query,page,candidateRetry]);
 async function submit(e:FormEvent){e.preventDefault();if(busy)return;if(!record&&!selected){setError('Chọn tài khoản nhân sự hiện có trước khi lưu.');return;}
  const body={employeeCode:code.trim(),department:department.trim(),status,...(record?{expectedRevision:record.revision,reason:reason.trim()}:{userId:selected!.id})},serialized=JSON.stringify(body);
  if(!operation.current||operation.current.body!==serialized)operation.current={body:serialized,key:crypto.randomUUID()};
  setBusy(true);setError('');const abort=new AbortController();controller.current=abort;
  try{const saved=await saveEmployee(record?.id,body,session.csrfToken,operation.current.key,AbortSignal.any([abort.signal,AbortSignal.timeout(10000)]));if(active.current)onSaved(saved);}
  catch(e){if(active.current)setError(e instanceof Error?e.message:'Không thể lưu hồ sơ.');}finally{if(active.current)setBusy(false);}
 }
 return <form className="employee-form" onSubmit={submit}>
  {!record&&<section aria-label="Chọn tài khoản nhân sự"><h3>Tài khoản nhân sự hiện có</h3><p>Hồ sơ không tạo quyền đăng nhập. Tài khoản mới do Quản trị viên cấp riêng.</p><div className="employee-actions"><label>Tìm tên đăng nhập<input value={search} maxLength={100} onChange={e=>setSearch(e.target.value)}/></label><button type="button" className="primary-button" disabled={finding||busy} onClick={()=>{setQuery(search.trim());setPage(1);setCandidateRetry(v=>v+1);}}>Tìm tài khoản</button></div>
   {finding&&<p role="status">Đang tìm tài khoản…</p>}{candidateError&&<p role="alert">{candidateError}</p>}{!finding&&!candidateError&&!options.length&&<p>Không có tài khoản nhân sự chưa gắn hồ sơ phù hợp.</p>}
   <ul className="employee-candidates">{options.map(c=><li key={c.id}><span>{c.username} · {c.role} · {c.accountStatus}</span><button type="button" className="primary-button" aria-pressed={selected?.id===c.id} disabled={busy} onClick={()=>setSelected(c)}>Chọn {c.username}</button></li>)}</ul>
   {!finding&&!candidateError&&<nav className="management-pagination" aria-label="Phân trang tài khoản"><button type="button" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Trước</button><span>Trang {page} · {total} tài khoản</span><button type="button" disabled={page*20>=total} onClick={()=>setPage(p=>p+1)}>Sau</button></nav>}
   {selected&&<p>Tài khoản đã chọn: {selected.username} (#{selected.id})</p>}
  </section>}
  <fieldset disabled={busy}><legend>{record?'Thông tin cần cập nhật':'Thông tin hồ sơ'}</legend>
   {record&&<p>Tài khoản liên kết: #{record.userId} · Không thay đổi khi sửa hồ sơ.</p>}
   <label>Mã nhân viên<input required maxLength={50} value={code} onChange={e=>{onEditing?.();setCode(e.target.value);}}/></label>
   <label>Bộ phận<input maxLength={80} value={department} onChange={e=>{onEditing?.();setDepartment(e.target.value);}}/></label>
   <label>Trạng thái làm việc<select aria-label="Trạng thái làm việc" required value={status} onChange={e=>{onEditing?.();setStatus(e.target.value);}}><option value="" disabled>Chọn trạng thái</option><option value="ACTIVE">Đang làm việc</option><option value="INACTIVE">Ngừng làm việc</option></select></label>
   {record&&<label>Lý do thay đổi<textarea required minLength={5} maxLength={500} value={reason} onChange={e=>{onEditing?.();setReason(e.target.value);}}/></label>}
   <p>Ngừng làm việc không tự khóa tài khoản hoặc đổi vai trò. Quản trị viên phải kiểm tra và khóa tài khoản riêng.</p>
   <button className="primary-button" type="submit">{busy?'Đang lưu…':record?'Lưu thay đổi':'Tạo hồ sơ nhân viên'}</button>
  </fieldset>{busy&&<p role="status">Đang lưu hồ sơ…</p>}{error&&<p role="alert" className="form-error">{error} Nếu hồ sơ đã thay đổi, hãy tải lại để đối chiếu trước khi lưu.</p>}
 </form>;
}
