import {useEffect,useRef,useState,type FormEvent} from 'react';
import {getSession} from '../auth/auth.api';
import {receiptUnits,resolveReceiptQc,type ReceiptItem,type ReceiptUnit} from './goods-receipts.api';
export default function ReceiptQcForm({receiptId,item,onDone,onCancel}:{receiptId:string;item:ReceiptItem;onDone:()=>void;onCancel:()=>void}){
  const [accepted,setAccepted]=useState('0'),[rejected,setRejected]=useState('0'),[note,setNote]=useState(''),[page,setPage]=useState(1),[units,setUnits]=useState<ReceiptUnit[]>([]),[total,setTotal]=useState(0);
  const [selected,setSelected]=useState<Record<string,'ACCEPTED'|'REJECTED'>>({}),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState('');
  const running=useRef(false),operation=useRef<{fingerprint:string;key:string}|null>(null),vehicle=item.kind==='VEHICLE';
  useEffect(()=>{let active=true;if(!vehicle)return()=>{active=false};setLoading(true);setError('');receiptUnits(receiptId,item.id,page).then(v=>{if(active){setUnits(v.units);setTotal(v.total)}}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không tải được số khung.')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false};},[receiptId,item.id,page,vehicle]);
  const a=vehicle?Object.values(selected).filter(v=>v==='ACCEPTED').length:Number(accepted),r=vehicle?Object.values(selected).filter(v=>v==='REJECTED').length:Number(rejected),valid=a+r>0&&a+r<=item.pending;
  async function submit(event:FormEvent){event.preventDefault();if(running.current||!valid)return;running.current=true;setBusy(true);setError('');try{
    const input={itemId:item.id,expectedPending:item.pending,accepted:a,rejected:r,note:note.trim(),vehicles:Object.entries(selected).map(([id,quality])=>({id,quality})).sort((x,y)=>BigInt(x.id)<BigInt(y.id)?-1:1)};
    const fingerprint=JSON.stringify(input);if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
    const session=await getSession();await resolveReceiptQc(receiptId,input,session.csrfToken,operation.current.key);onDone();
  }catch(cause){setError(`${cause instanceof Error?cause.message:'Không thể lưu QC.'} Tải lại phiếu nếu lượng chờ QC đã thay đổi.`);}finally{running.current=false;setBusy(false);}}
  return <section className="management-section"><h2>QC bổ sung · {item.sku}</h2><p>Còn {item.pending} chờ QC. Chỉ phần chuyển sang QC đạt được giải phóng cách ly và tính vào bình quân. Tồn vật lý và lượng PO đã nhận không tăng lần nữa.</p>
    {error&&<p role="alert" className="form-error">{error}</p>}
    <form className="management-form receipt-form" onSubmit={submit}>
      {!vehicle&&<><label htmlFor="qc-accepted">Số chờ chuyển đạt</label><input id="qc-accepted" type="number" step="1" min="0" max={item.pending} required disabled={busy} value={accepted} onChange={e=>setAccepted(e.target.value)}/><label htmlFor="qc-rejected">Số chờ chuyển loại</label><input id="qc-rejected" type="number" step="1" min="0" max={item.pending} required disabled={busy} value={rejected} onChange={e=>setRejected(e.target.value)}/></>}
      {vehicle&&<div className="receipt-form-wide"><h3>Số khung trên dòng nhận</h3>{loading&&<p role="status">Đang tải số khung…</p>}{!loading&&units.map(unit=><div key={unit.id} className="receipt-unit"><span>{unit.frameNumber} · {unit.status}</span>{unit.qcSource==='STOCK_COUNT'&&<a href={`/management/stock-counts/${unit.recoveryCountId}`}>QC theo phiếu kiểm kê #{unit.recoveryCountId}</a>}{unit.status==='QC_PENDING'&&unit.qcSource!=='STOCK_COUNT'&&<label>Kết quả QC {unit.frameNumber}<select aria-label={`Kết quả QC ${unit.frameNumber}`} disabled={busy} value={selected[unit.id]??''} onChange={e=>{const value=e.target.value;setSelected(old=>{const next={...old};if(value)next[unit.id]=value as 'ACCEPTED'|'REJECTED';else delete next[unit.id];return next})}}><option value="">Chưa xử lý</option><option value="ACCEPTED">QC đạt</option><option value="REJECTED">Bị loại</option></select></label>}</div>)}
        <nav className="management-pagination" aria-label="Phân trang số khung"><button type="button" disabled={busy||loading||page<=1} onClick={()=>setPage(p=>p-1)}>Số khung trước</button><span>Trang {page} · {total} xe</span><button type="button" disabled={busy||loading||page*20>=total} onClick={()=>setPage(p=>p+1)}>Số khung sau</button></nav></div>}
      <p className="receipt-form-wide" role="status">Đạt: {a} · Bị loại: {r} · Dự kiến còn chờ: {item.pending-a-r}</p>
      <label htmlFor="qc-note">Biên bản QC bổ sung</label><textarea id="qc-note" required minLength={5} maxLength={1000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)}/>
      <div className="receipt-actions receipt-form-wide"><button disabled={busy||loading||!valid}>{busy?'Đang lưu QC…':'Lưu QC bổ sung'}</button><button type="button" disabled={busy} onClick={onCancel}>Đóng kiểm định</button></div>
    </form></section>;
}
