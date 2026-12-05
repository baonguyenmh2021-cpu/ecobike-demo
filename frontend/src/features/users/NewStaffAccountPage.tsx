import {useEffect,useRef,useState} from 'react';
import {Link,useNavigate,useOutletContext} from 'react-router-dom';
import {proposeStaff} from './staff-approvals.api';
import type {AuthSession} from '../auth/auth.api';
import {createStaff,staffOptions,type StaffOptions,type StaffReceipt} from './staff-accounts.api';
import '../employees/employees.css';
import './users.css';
const empty={username:'',email:'',roleId:'',employeeCode:'',department:'',reason:''};
export default function NewStaffAccountPage({privileged=false}:{privileged?:boolean}){
 const navigate=useNavigate();
 const session=useOutletContext<AuthSession>(),allowed=session?.sessionScope==='FULL'&&session.permissions.includes('UC60');
 const [options,setOptions]=useState<StaffOptions|null>(null),[form,setForm]=useState(empty),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[receipt,setReceipt]=useState<StaffReceipt|null>(null),[refresh,setRefresh]=useState(0);
 const intent=useRef<{body:string;key:string}|null>(null),submitting=useRef(false);
 useEffect(()=>{let live=true;setOptions(null);setLoading(true);setError('');setForm(v=>({...v,roleId:''}));
  if(!allowed){setLoading(false);return;}
  staffOptions().then(value=>{if(live)setOptions(value);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Không tải được vai trò.');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};
 },[allowed,refresh,privileged]);
 async function submit(){
  if(!options||submitting.current)return;submitting.current=true;setBusy(true);setError('');
  const body={...form,expectedRoleRevision:options.revision},serialized=JSON.stringify(body);
  if(intent.current?.body!==serialized)intent.current={body:serialized,key:crypto.randomUUID()};
  try{if(privileged){const proposed=await proposeStaff(body,session.csrfToken,intent.current.key);navigate('/management/staff-account-requests?request='+proposed.id);}else setReceipt(await createStaff(body,session.csrfToken,intent.current.key));}catch(e){setError(e instanceof Error?e.message:'Không tạo được tài khoản.');}finally{submitting.current=false;setBusy(false);}
 }
 const ready=privileged||options?.credentialPolicy.ready&&options.credentialPolicy.encryptionReady,roles=options?.roles.filter(r=>privileged?r.privilegedEligible:r.eligible)??[];
 return <main className="management-main employee-page"><h1>{privileged?'Đề xuất tài khoản Owner/Admin':'Tạo tài khoản nhân sự'}</h1><p>Tài khoản nhân viên nghiệp vụ bắt buộc đổi mật khẩu tạm trước khi làm việc.</p>
 {!allowed?<p role="alert">Bạn cần phiên đầy đủ và quyền UC60 để tạo tài khoản.</p>:<>
 {loading&&<p role="status">Đang tải vai trò và chính sách mật khẩu…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
 {!receipt&&<div className="employee-actions"><button className="primary-button" type="button" disabled={busy||loading} onClick={()=>setRefresh(v=>v+1)}>Tải lại vai trò</button></div>}
 {options&&!receipt&&<><p>Owner/Admin phải được Owner duyệt độc lập. Chưa tạo tài khoản hoặc cấp mật khẩu khi chỉ trình đề xuất. <Link to="/management/staff-account-requests">Xem đề xuất đặc quyền</Link></p>
 {!ready&&<p role="alert">Chưa có cấu hình thời hạn hoặc mã hóa hợp lệ. Không thể tạo tài khoản.</p>}
 {!roles.length&&<p>Không có vai trò nhân viên hợp lệ để tạo trực tiếp.</p>}
 <form className="employee-form" onSubmit={e=>{e.preventDefault();void submit();}}><fieldset disabled={busy||!ready||!roles.length}><legend>Thông tin nhân viên mới</legend>
 <label>Tên đăng nhập<input aria-describedby="staff-username-help" aria-label="Tên đăng nhập" required minLength={3} maxLength={40} pattern="[A-Za-z][A-Za-z0-9_]{2,39}" autoComplete="off" value={form.username} onChange={e=>setForm({...form,username:e.target.value})}/><small id="staff-username-help">Bắt đầu bằng chữ; chỉ dùng chữ, số và dấu gạch dưới.</small></label>
 <label>Email nhận thông tin đăng nhập<input required type="email" maxLength={254} autoComplete="off" value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></label>
 <label>Vai trò nhân viên<select required value={form.roleId} onChange={e=>setForm({...form,roleId:e.target.value})}><option value="">Chọn vai trò</option>{roles.map(r=><option key={r.id} value={r.id}>{r.name===r.code?r.code:r.name+' ('+r.code+')'}</option>)}</select></label>
 <label>Mã nhân viên<input required maxLength={50} value={form.employeeCode} onChange={e=>setForm({...form,employeeCode:e.target.value})}/></label>
 <label>Bộ phận<input maxLength={80} value={form.department} onChange={e=>setForm({...form,department:e.target.value})}/></label>
 <label>Lý do cấp tài khoản<textarea required minLength={5} maxLength={500} value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}/></label>
 <p>{privileged?'Chỉ lưu gói đề xuất. Sau khi Owner duyệt, Admin kích hoạt để cấp mật khẩu tạm theo cấu hình hiện hành.':<>Mật khẩu do server sinh, có hiệu lực {options.credentialPolicy.hours} giờ và được đưa vào hàng đợi email mã hóa. Việc tạo tài khoản không xác minh email thay nhân viên.</>}</p>
 <button className="primary-button" type="submit">{busy?'Đang xử lý…':privileged?'Trình Owner duyệt':'Tạo nhân viên'}</button></fieldset></form></>}
 {receipt&&<section className="management-section" aria-labelledby="staff-created"><h2 id="staff-created">Đã tạo tài khoản {receipt.username}</h2><p role="status">Hồ sơ {receipt.employeeCode} · {receipt.role}</p><p>Thông tin đăng nhập đã được xếp hàng gửi email khi tạo. Đây chưa phải xác nhận email đã gửi thành công.</p><p>Hết hạn mật khẩu tạm: <time dateTime={receipt.temporaryPasswordExpiresAt}>{new Date(receipt.temporaryPasswordExpiresAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</time>.</p><p>Nhân viên phải đổi mật khẩu trước khi sử dụng nghiệp vụ.</p>{session.permissions.includes('UC62')&&<p><Link to={'/management/users/'+receipt.id}>Xem trạng thái tài khoản</Link></p>}<button type="button" className="primary-button" onClick={()=>{setReceipt(null);setForm(empty);intent.current=null;setRefresh(v=>v+1);}}>Tạo nhân viên tiếp theo</button></section>}
 </>}</main>;
}
