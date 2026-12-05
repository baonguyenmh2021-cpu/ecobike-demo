import {useEffect,useState} from 'react';import {Link,useParams,useOutletContext} from 'react-router-dom';
import type {AuthSession} from '../auth/auth.api';
import {employee,type Employee} from './employees.api';import EmployeeForm from './EmployeeForm';import './employees.css';
export default function EmployeeDetailPage(){
 const session=useOutletContext<AuthSession>(),canManage=session?.sessionScope==='FULL'&&session.permissions.includes('UC46');
 const {id=''}=useParams(),[record,setRecord]=useState<Employee|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0),[notice,setNotice]=useState('');
 useEffect(()=>{let live=true;setRecord(null);setError('');setLoading(true);if(!canManage){setLoading(false);setError('Bạn không có quyền quản lý nhân viên.');return;}employee(id).then(r=>{if(live)setRecord(r);}).catch(e=>{if(live)setError(e instanceof Error?e.message:'Không tải được hồ sơ.');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[id,retry,canManage]);
 return <main className="management-main employee-page"><Link to="/management/employees">Danh sách nhân viên</Link><h1>Hồ sơ nhân viên{record?' · '+record.employeeCode:''}</h1><button type="button" className="primary-button" disabled={loading} onClick={()=>{setNotice('');setRetry(v=>v+1);}}>Tải lại hồ sơ</button>
  {loading&&<p role="status">Đang tải hồ sơ…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {record&&canManage&&<section className="management-section"><h2>Hồ sơ làm việc</h2><p>Tài khoản: {record.username} · Vai trò hiện tại: {record.role} · Trạng thái tài khoản: {record.accountStatus}</p>{record.accountLockPending&&<p className="form-error">Đã ngừng làm việc nhưng tài khoản vẫn ACTIVE. Cần Quản trị viên kiểm tra và khóa tài khoản.</p>}<EmployeeForm key={record.revision} record={record} onEditing={()=>setNotice('')} onSaved={()=>{setNotice('Đã lưu hồ sơ. Quyền và trạng thái tài khoản không tự thay đổi.');setRetry(v=>v+1);}}/></section>}
 </main>;
}
