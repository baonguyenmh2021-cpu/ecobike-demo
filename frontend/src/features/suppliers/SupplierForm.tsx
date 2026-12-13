import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ApiRequestError} from '../../services/http-client';
import {getSession} from '../auth/auth.api';
import {saveSupplier,type Supplier} from './suppliers.api';

type Props={supplier?:Supplier;onSaved:(saved:Supplier)=>void};
export default function SupplierForm(props:Props){
  return <SupplierEditor key={`${props.supplier?.id??'new'}:${props.supplier?.revision??''}`} {...props}/>;
}

function SupplierEditor({supplier,onSaved}:Props){
  const [code,setCode]=useState(supplier?.code??''),[name,setName]=useState(supplier?.name??'');
  const [status,setStatus]=useState(supplier?(['ACTIVE','INACTIVE'].includes(supplier.status??'')?supplier.status!:''):'ACTIVE');
  const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [uncertain,setUncertain]=useState(false),[conflicted,setConflicted]=useState(false);
  const mounted=useRef(true),running=useRef(false),operation=useRef<{fingerprint:string;key:string}|null>(null);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);

  async function submit(event:FormEvent){
    event.preventDefault();if(running.current||conflicted)return;
    running.current=true;setBusy(true);setError('');let writeStarted=false,saved:Supplier|undefined;
    try{
      const input={code:code.trim(),name:name.trim(),status,...(supplier?{expectedRevision:supplier.revision,reason:reason.trim()}:{})};
      const fingerprint=JSON.stringify({id:supplier?.id,...input});
      if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
      const session=await getSession();if(!mounted.current)return;
      writeStarted=true;saved=await saveSupplier(supplier?.id??null,input,session.csrfToken,operation.current.key);
    }catch(cause){
      if(!mounted.current)return;
      const unknown=writeStarted&&(!(cause instanceof ApiRequestError)||cause.status>=500);
      if(unknown){
        setUncertain(true);
        setError('Chưa xác nhận được kết quả lưu. Giữ nguyên nội dung và thử lại cùng thao tác để đối chiếu; không tạo hồ sơ lần nữa bằng mã khác. Bạn cũng có thể tra cứu theo mã nhà cung cấp.');
      }else if(supplier&&cause instanceof ApiRequestError&&cause.status===409){
        setConflicted(true);setError(`${cause.message} Nội dung đang nhập được giữ lại. Chọn “Tải lại hồ sơ” để đối chiếu nguồn mới trước khi lưu tiếp.`);
      }else setError(`${cause instanceof Error?cause.message:'Không thể lưu nhà cung cấp.'} Kiểm tra quyền, phiên đăng nhập hoặc mã trùng trước khi thử lại.`);
    }finally{
      running.current=false;if(mounted.current)setBusy(false);
    }
    if(saved&&mounted.current)onSaved(saved);
  }
  const locked=busy||uncertain||conflicted;
  return <form className="management-form" onSubmit={submit}>
    {error&&<p className="form-error supplier-form-wide" role="alert">{error}</p>}
    <label htmlFor="supplier-code">Mã nhà cung cấp</label><input id="supplier-code" required maxLength={60} disabled={locked} value={code} onChange={event=>setCode(event.target.value)}/>
    <label htmlFor="supplier-name">Tên nhà cung cấp</label><input id="supplier-name" required maxLength={200} disabled={locked} value={name} onChange={event=>setName(event.target.value)}/>
    <label htmlFor="supplier-status">Trạng thái sử dụng</label><select id="supplier-status" required disabled={locked} value={status} onChange={event=>setStatus(event.target.value)}>{!['ACTIVE','INACTIVE'].includes(status)&&<option value={status}>Chọn lại trạng thái hợp lệ</option>}<option value="ACTIVE">Đang sử dụng</option><option value="INACTIVE">Ngừng sử dụng</option></select>
    {supplier&&<><label htmlFor="supplier-reason">Lý do thay đổi</label><textarea id="supplier-reason" required minLength={5} maxLength={1000} disabled={locked} value={reason} onChange={event=>setReason(event.target.value)}/></>}
    <button className="primary-button" disabled={busy||conflicted}>{busy?'Đang lưu…':uncertain?'Thử lại thao tác đã gửi':supplier?'Lưu thay đổi':'Tạo nhà cung cấp'}</button>
  </form>;
}
