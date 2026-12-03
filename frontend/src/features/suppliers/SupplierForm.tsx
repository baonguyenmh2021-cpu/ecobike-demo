import {useRef,useState,type FormEvent} from 'react';import {getSession} from '../auth/auth.api';import {saveSupplier,type Supplier} from './suppliers.api';
export default function SupplierForm({supplier,onSaved}:{supplier?:Supplier;onSaved:(saved:Supplier)=>void}){
 const [code,setCode]=useState(supplier?.code??''),[name,setName]=useState(supplier?.name??''),[status,setStatus]=useState(supplier?(['ACTIVE','INACTIVE'].includes(supplier.status??'')?supplier.status!:''):'ACTIVE'),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const running=useRef(false),operation=useRef<{fingerprint:string;key:string}|null>(null);
 async function submit(e:FormEvent){e.preventDefault();if(running.current)return;running.current=true;setBusy(true);setError('');try{
  const input={code:code.trim(),name:name.trim(),status,...(supplier?{expectedRevision:supplier.revision,reason:reason.trim()}:{})},fingerprint=JSON.stringify({id:supplier?.id,...input});
  if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
  const session=await getSession();onSaved(await saveSupplier(supplier?.id??null,input,session.csrfToken,operation.current.key));
 }catch(cause){setError(`${cause instanceof Error?cause.message:'Không thể lưu nhà cung cấp.'} Kiểm tra mã trùng hoặc tải lại hồ sơ nếu dữ liệu đã thay đổi.`);}finally{running.current=false;setBusy(false);}}
 return <form className="management-form" onSubmit={submit}>
  {error&&<p className="form-error supplier-form-wide" role="alert">{error}</p>}
  <label htmlFor="supplier-code">Mã nhà cung cấp</label><input id="supplier-code" required maxLength={60} disabled={busy} value={code} onChange={e=>setCode(e.target.value)}/>
  <label htmlFor="supplier-name">Tên nhà cung cấp</label><input id="supplier-name" required maxLength={200} disabled={busy} value={name} onChange={e=>setName(e.target.value)}/>
  <label htmlFor="supplier-status">Trạng thái sử dụng</label><select id="supplier-status" required disabled={busy} value={status} onChange={e=>setStatus(e.target.value)}>{!['ACTIVE','INACTIVE'].includes(status)&&<option value={status}>Chọn lại trạng thái hợp lệ</option>}<option value="ACTIVE">Đang sử dụng</option><option value="INACTIVE">Ngừng sử dụng</option></select>
  {supplier&&<><label htmlFor="supplier-reason">Lý do thay đổi</label><textarea id="supplier-reason" required minLength={5} maxLength={1000} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/></>}
  <button className="primary-button" disabled={busy}>{busy?'Đang lưu…':supplier?'Lưu thay đổi':'Tạo nhà cung cấp'}</button>
 </form>;
}
