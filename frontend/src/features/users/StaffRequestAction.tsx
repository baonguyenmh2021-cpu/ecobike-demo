import {useRef,useState} from 'react';
import {staffRequestAction,type StaffRequest} from './staff-approvals.api';
export default function StaffRequestAction({record,csrf,onSaved}:{record:StaffRequest;csrf:string;onSaved:()=>void}){
 const [reason,setReason]=useState(''),[decision,setDecision]=useState<'APPROVED'|'REJECTED'>(record.canApprove===false?'REJECTED':'APPROVED'),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const intent=useRef<{body:string;key:string}|null>(null),sending=useRef(false);
 const owner=record.canDecide;
 async function submit(){if(!confirmed||sending.current)return;sending.current=true;setBusy(true);setError('');const body={expectedVersion:record.version,expectedRevision:record.sourceRevision,reason:reason.trim(),...(owner?{decision}:{})},serialized=JSON.stringify({id:record.id,...body});if(intent.current?.body!==serialized)intent.current={body:serialized,key:crypto.randomUUID()};try{await staffRequestAction(record.id,owner?'decision':'activate',body,csrf,intent.current.key);onSaved();}catch(e){setError(e instanceof Error?e.message:'Không lưu được thao tác.');}finally{sending.current=false;setBusy(false);}}
 return <form className="employee-form" onSubmit={e=>{e.preventDefault();void submit();}}><fieldset disabled={busy}><legend>{owner?'Quyết định Owner độc lập':'Kích hoạt theo phê duyệt'}</legend>
 {owner&&<label>Quyết định<select aria-label="Quyết định" value={decision} onChange={e=>setDecision(e.target.value as 'APPROVED'|'REJECTED')}><option value="APPROVED" disabled={record.canApprove===false}>Duyệt đề xuất</option><option value="REJECTED">Từ chối đề xuất</option></select></label>}
 <label>Lý do thao tác<textarea required minLength={5} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 <label className="account-confirmation"><input required type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/><span>{owner?'Tôi đã đối chiếu gói đề xuất và thực hiện quyết định độc lập.':'Tôi xác nhận cấp đúng tài khoản và vai trò đã được Owner duyệt.'}</span></label>
 {error&&<p role="alert" className="form-error">{error}</p>}<button className="primary-button" type="submit">{busy?'Đang xử lý…':owner?'Ghi quyết định Owner':'Kích hoạt tài khoản đã duyệt'}</button>
 </fieldset></form>;
}
