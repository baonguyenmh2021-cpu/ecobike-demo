import {useEffect,useState} from 'react';
import {Link,useOutletContext,useParams} from 'react-router-dom';
import type {AuthSession} from '../auth/auth.api';
import {account,type AccountDetail} from './users.api';
import AccountStatusForm from './AccountStatusForm';
import StaffResetPanel from './StaffResetPanel';
import './users.css';
import '../employees/employees.css';

export default function UserDetailPage(){
 const session=useOutletContext<AuthSession>(),canRead=session?.sessionScope==='FULL'&&session.permissions.includes('UC62'),{id=''}=useParams();
 const [record,setRecord]=useState<AccountDetail|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>setNotice(''),[id]);
 useEffect(()=>{let live=true;setRecord(null);setLoading(true);setError('');
  if(!canRead){setLoading(false);setError('Bạn không có quyền quản lý trạng thái tài khoản.');return;}
  account(id).then(r=>{if(live)setRecord(r);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Không tải được tài khoản.');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};
 },[id,retry,canRead]);
 return <main className="management-main employee-page"><Link to="/management/users">Danh sách tài khoản</Link><h1>Tài khoản{record?' · '+record.username:''}</h1><button type="button" className="primary-button" disabled={loading} onClick={()=>{setNotice('');setRetry(v=>v+1);}}>Tải lại trạng thái</button>
  {loading&&<p role="status">Đang tải trạng thái…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {record&&canRead&&<section className="management-section"><h2>Trạng thái đăng nhập</h2><p>Vai trò: {record.role} · Trạng thái: <strong>{record.status}</strong></p><p>Hồ sơ: {record.profile?.employeeCode??'Chưa có hồ sơ làm việc'}{record.profile?' · '+record.profile.workingStatus:''}</p><p>Thao tác khóa/mở khóa không thay đổi vai trò, mật khẩu hoặc trạng thái làm việc.</p><AccountStatusForm key={record.revision} record={record} onSaved={()=>{setNotice('Đã cập nhật trạng thái tài khoản. Phiên đăng nhập cũ không được phục hồi.');setRetry(v=>v+1);}} onEditing={()=>setNotice('')}/></section>}
 {record&&session.sessionScope==='FULL'&&session.permissions.includes('UC63')&&<StaffResetPanel key={id} id={id} csrf={session.csrfToken}/>}
 </main>;
}
