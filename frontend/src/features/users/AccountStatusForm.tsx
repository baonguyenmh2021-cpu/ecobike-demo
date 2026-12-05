import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useOutletContext} from 'react-router-dom';
import type {AuthSession} from '../auth/auth.api';
import {changeStatus,type AccountDetail} from './users.api';
import './users.css';

export default function AccountStatusForm({record,onSaved,onEditing}:{record:AccountDetail;onSaved:()=>void;onEditing:()=>void}){
 const session=useOutletContext<AuthSession>(),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const live=useRef(true),controller=useRef<AbortController|null>(null),operation=useRef<{body:string;key:string}|null>(null);
 const target=record.status==='ACTIVE'?'LOCKED':'ACTIVE',canChange=record.status==='ACTIVE'?record.canLock:record.status==='LOCKED'&&record.canUnlock;
 useEffect(()=>{live.current=true;return()=>{live.current=false;controller.current?.abort();};},[]);
 async function submit(e:FormEvent){e.preventDefault();if(busy||!canChange||!confirmed)return;
  const body={status:target as 'ACTIVE'|'LOCKED',expectedRevision:record.revision,reason:reason.trim()},serialized=JSON.stringify(body);
  if(!operation.current||operation.current.body!==serialized)operation.current={body:serialized,key:crypto.randomUUID()};
  setBusy(true);setError('');const abort=new AbortController();controller.current=abort;
  try{await changeStatus(record.id,body,session.csrfToken,operation.current.key,AbortSignal.any([abort.signal,AbortSignal.timeout(10000)]));if(live.current)onSaved();}
  catch(e){if(live.current)setError(e instanceof Error?e.message:'Chưa thay đổi được tài khoản.');}finally{if(live.current)setBusy(false);}
 }
 return <form className="employee-form" onSubmit={submit}><fieldset disabled={busy||!canChange}><legend>{target==='LOCKED'?'Khóa tài khoản':'Mở khóa tài khoản'}</legend>
  {!canChange&&<p>Không có chuyển trạng thái được phép cho tài khoản này. Không tự khóa, khóa Admin cuối hoặc kích hoạt tài khoản chờ xác minh.</p>}
  <p>{target==='LOCKED'?'Khóa sẽ thu hồi mọi phiên hiện có của tài khoản này.':'Mở khóa không phục hồi phiên cũ, không đổi mật khẩu hoặc vai trò. Người dùng phải đăng nhập lại.'}</p>
  <label>Lý do thay đổi tài khoản<textarea required minLength={5} maxLength={500} value={reason} onChange={e=>{onEditing();setReason(e.target.value);}}/></label>
  <label className="account-confirmation"><input type="checkbox" required checked={confirmed} onChange={e=>{onEditing();setConfirmed(e.target.checked);}}/> Tôi xác nhận {target==='LOCKED'?'khóa':'mở khóa'} tài khoản {record.username}</label>
  <button className="primary-button" type="submit">{busy?'Đang xử lý…':target==='LOCKED'?'Khóa và thu hồi phiên':'Mở khóa tài khoản'}</button>
 </fieldset>{busy&&<p role="status">Đang cập nhật trạng thái…</p>}{error&&<p role="alert" className="form-error">{error} Hãy tải lại để đối chiếu nếu trạng thái đã thay đổi.</p>}</form>;
}
