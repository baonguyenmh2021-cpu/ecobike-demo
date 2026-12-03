import {useRef,useState,type FormEvent} from 'react';
import {getSession} from '../auth/auth.api';
import {purchaseMoney} from '../procurement/procurement.api';
import {createReceipt,type ReceiptInspection,type ReceiptVehicle} from './goods-receipts.api';
export default function ReceiptForm({data,onCreated}:{data:ReceiptInspection;onCreated:(id:string)=>void}){
  const [lineId,setLineId]=useState(''),[received,setReceived]=useState('1'),[accepted,setAccepted]=useState('1'),[rejected,setRejected]=useState('0'),[pending,setPending]=useState('0'),[note,setNote]=useState('');
  const [vehicles,setVehicles]=useState<ReceiptVehicle[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const operation=useRef<{fingerprint:string;key:string}|null>(null),running=useRef(false);
  const line=data.lines.find(l=>l.id===lineId),vehicle=line?.kind==='VEHICLE';
  const qty=Number(received),balanced=Number(accepted)+Number(rejected)+Number(pending)===qty;
  function resize(count:number){setVehicles(old=>Array.from({length:Math.min(200,Math.max(0,count))},(_,index)=>old[index]??{frameNumber:'',quality:'PENDING'}));}
  function editUnit(index:number,patch:Partial<ReceiptVehicle>){setVehicles(old=>old.map((v,i)=>i===index?{...v,...patch}:v));}
  async function submit(event:FormEvent){event.preventDefault();if(running.current||!line||!balanced)return;running.current=true;setBusy(true);setError('');try{
    const input={purchaseOrderId:data.source.id,expectedVersion:data.source.version,lines:[{purchaseOrderItemId:line.id,received:qty,accepted:Number(accepted),rejected:Number(rejected),pending:Number(pending),note:note.trim(),vehicles:vehicle?vehicles:[]}]};
    const fingerprint=JSON.stringify(input);if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
    const session=await getSession();const result=await createReceipt(input,session.csrfToken,operation.current.key);onCreated(result.id);
  }catch(cause){setError(`${cause instanceof Error?cause.message:'Không thể nhận hàng.'} Nếu đơn hoặc tồn kho vừa thay đổi, tải lại trước khi ghi một đợt mới.`);}finally{running.current=false;setBusy(false);}}
  return <section className="management-section"><h2>Nhận một đợt hàng</h2><p>Mỗi lần ghi nhận dưới đây áp dụng cho một dòng PO. Giá nhập theo dòng đã duyệt; chênh lệch giá cần được xử lý riêng. Hàng bị loại và chờ QC được cách ly. Chỉ hàng QC đạt làm tăng tồn bán được và giá vốn bình quân.</p>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <form className="management-form receipt-form" onSubmit={submit}>
      <label htmlFor="receipt-line">Dòng đơn nhập</label><select id="receipt-line" required disabled={busy} value={lineId} onChange={e=>{setLineId(e.target.value);resize(qty)}}><option value="">Chọn dòng còn hàng chưa nhận</option>{data.lines.filter(l=>BigInt(l.remaining)>0n).map(l=><option key={l.id} value={l.id}>{l.sku} · còn {l.remaining}</option>)}</select>
      {line&&<p className="receipt-form-wide">{line.name} · Giá nhập {purchaseMoney(line.unitCost)} · Khả dụng hiện tại {line.available??'chưa có tồn'}</p>}
      <label htmlFor="receipt-received">Số thực nhận</label><input id="receipt-received" type="number" min="1" max={vehicle?Math.min(200,Number(line?.remaining??200)):line?.remaining??2147483647} step="1" required disabled={busy} value={received} onChange={e=>{setReceived(e.target.value);resize(Number(e.target.value))}}/>
      <label htmlFor="receipt-accepted">QC đạt</label><input id="receipt-accepted" type="number" min="0" max={received} step="1" required disabled={busy} value={accepted} onChange={e=>setAccepted(e.target.value)}/>
      <label htmlFor="receipt-rejected">Bị loại</label><input id="receipt-rejected" type="number" min="0" max={received} step="1" required disabled={busy} value={rejected} onChange={e=>setRejected(e.target.value)}/>
      <label htmlFor="receipt-pending">Chờ QC</label><input id="receipt-pending" type="number" min="0" max={received} step="1" required disabled={busy} value={pending} onChange={e=>setPending(e.target.value)}/>
      <p className="receipt-form-wide" role="status">{balanced?`Tổng QC khớp. Tăng tồn bán được: ${accepted}; tăng cách ly: ${Number(rejected)+Number(pending)}.`:'QC đạt + bị loại + chờ QC phải bằng số thực nhận.'}</p>
      <label htmlFor="receipt-note">Ghi chú kiểm định</label><textarea id="receipt-note" required minLength={5} maxLength={1000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)}/>
      {vehicle&&<fieldset className="receipt-form-wide"><legend>Số khung từng xe thực nhận</legend><p>Tối đa 200 xe mỗi dòng trong một đợt. Kết quả từng xe phải khớp tổng QC phía trên.</p>{vehicles.map((v,i)=><div className="receipt-vehicle" key={i}>
        <label>Số khung xe {i+1}<input required maxLength={100} disabled={busy} value={v.frameNumber} onChange={e=>editUnit(i,{frameNumber:e.target.value})}/></label>
        <label>Số máy xe {i+1}<input maxLength={100} disabled={busy} value={v.motorNumber??''} onChange={e=>editUnit(i,{motorNumber:e.target.value||undefined})}/></label>
        <label>Serial pin xe {i+1}<input maxLength={120} disabled={busy} value={v.batterySerial??''} onChange={e=>editUnit(i,{batterySerial:e.target.value||undefined})}/></label>
        <label>QC xe {i+1}<select aria-label={`QC xe ${i+1}`} disabled={busy} value={v.quality} onChange={e=>editUnit(i,{quality:e.target.value as ReceiptVehicle['quality']})}><option value="ACCEPTED">QC đạt</option><option value="REJECTED">Bị loại</option><option value="PENDING">Chờ QC</option></select></label>
      </div>)}</fieldset>}
      <button type="submit" disabled={busy||!line||!balanced}>{busy?'Đang ghi nhận…':'Ghi nhận nhập kho'}</button>
    </form></section>;
}
