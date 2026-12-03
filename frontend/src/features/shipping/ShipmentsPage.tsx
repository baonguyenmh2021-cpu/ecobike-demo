import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useOutletContext,useSearchParams} from 'react-router-dom';
import type {AuthSession} from '../auth/auth.api';
import {createShipment,getShipments,updateShipment,type Shipment,type ShippingList} from './shipping.api';

const labels:Record<string,string>={PENDING:'Chờ bàn giao',HANDED_OVER:'Đã bàn giao',DELIVERED:'Đã giao',PARTIALLY_DELIVERED:'Đã giao một phần',FAILED:'Giao thất bại'};
function nextStatuses(row:Shipment):string[]{
  if(row.status==='HANDED_OVER')return row.shipmentType==='INBOUND'?['PARTIALLY_DELIVERED','DELIVERED','FAILED']:['DELIVERED','FAILED'];
  if(row.status==='PARTIALLY_DELIVERED'&&row.shipmentType==='INBOUND')return ['PARTIALLY_DELIVERED','DELIVERED','FAILED'];
  return ['PENDING','FAILED'].includes(row.status)?['HANDED_OVER']:[];
}
export default function ShipmentsPage(){
  const [params]=useSearchParams();
  const incoming=params.get('shipmentType')==='INBOUND'&&/^[1-9]\d{0,18}$/.test(params.get('sourceId')??'');
  const session=useOutletContext<AuthSession>();
  const [page,setPage]=useState(1),[filter,setFilter]=useState(''),[revision,setRevision]=useState(0);
  const [data,setData]=useState<ShippingList|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [kind,setKind]=useState(incoming?'INBOUND':'OUTBOUND'),[source,setSource]=useState(incoming?params.get('sourceId')!:'');
  const [carrier,setCarrier]=useState(''),[tracking,setTracking]=useState('');
  const [selected,setSelected]=useState<Shipment|null>(null),[next,setNext]=useState('HANDED_OVER'),[proof,setProof]=useState(''),[reason,setReason]=useState('');
  const operation=useRef<{fingerprint:string;key:string}|null>(null),running=useRef(false);
  useEffect(()=>{let active=true;setLoading(true);setData(null);getShipments(page,filter).then(v=>{if(active)setData(v)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Không tải được vận đơn.');}).finally(()=>{if(active)setLoading(false)});return()=>{active=false};},[page,filter,revision]);
  async function submit(event:FormEvent,mode:'CREATE'|'EVENT'){
    event.preventDefault();if(running.current)return;running.current=true;setBusy(true);setError('');setNotice('');
    const input=mode==='CREATE'?{shipmentType:kind,sourceId:source,carrierId:carrier,trackingCode:tracking}:{expectedStatus:selected!.status,status:next,proofUrl:proof,...(next==='FAILED'?{failureReason:reason}:{})};
    const fingerprint=JSON.stringify([mode,selected?.id,input]);if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
    try {
      if(mode==='CREATE')await createShipment(input as Parameters<typeof createShipment>[0],session.csrfToken,operation.current.key);
      else await updateShipment(selected!.id,input as Parameters<typeof updateShipment>[1],session.csrfToken,operation.current.key);
      operation.current=null;setSelected(null);setNotice('Đã lưu vận chuyển. Trạng thái tiền và tồn kho không tự thay đổi.');setRevision(v=>v+1);
    }catch(e){setError(e instanceof Error?e.message:'Không lưu được vận đơn.');}finally{running.current=false;setBusy(false);}
  }
  return <main className="management-main"><h1>Theo dõi vận chuyển</h1><p>Bàn giao khác giao thành công. COD được xác nhận riêng theo chứng từ tiền.</p>
    {error&&<p role="alert" className="form-error">{error}</p>}{notice&&<p role="status" className="form-success">{notice}</p>}
    <section className="management-section"><h2>Tạo vận đơn</h2><form className="management-form" onSubmit={e=>void submit(e,'CREATE')}>
      <label htmlFor="shipment-kind">Loại vận chuyển</label><select id="shipment-kind" disabled={busy} value={kind} onChange={e=>setKind(e.target.value)}><option value="OUTBOUND">Giao đơn bán</option><option value="INBOUND">Nhận đơn nhập</option></select>
      <label htmlFor="shipment-source">ID đơn nguồn</label><input id="shipment-source" required pattern="[1-9][0-9]*" inputMode="numeric" disabled={busy} value={source} onChange={e=>setSource(e.target.value)}/>
      <label htmlFor="shipment-carrier">Hãng vận chuyển</label><select id="shipment-carrier" required disabled={busy} value={carrier} onChange={e=>setCarrier(e.target.value)}><option value="">Chọn hãng</option>{data?.carriers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <label htmlFor="shipment-tracking">Mã vận đơn</label><input id="shipment-tracking" required minLength={3} maxLength={120} disabled={busy} value={tracking} onChange={e=>setTracking(e.target.value)}/>
      <button type="submit" disabled={busy||loading}>Tạo vận đơn</button></form></section>
    {selected&&<section className="management-section"><h2>Cập nhật {selected.trackingCode}</h2><form className="management-form" onSubmit={e=>void submit(e,'EVENT')}>
      <label htmlFor="shipment-next">Trạng thái mới</label><select id="shipment-next" disabled={busy} value={next} onChange={e=>setNext(e.target.value)}>{nextStatuses(selected).map(s=><option key={s} value={s}>{labels[s]}</option>)}</select>
      <label htmlFor="shipment-proof">URL bằng chứng giao nhận (HTTPS)</label><input id="shipment-proof" type="url" required maxLength={1000} disabled={busy} value={proof} onChange={e=>setProof(e.target.value)}/>
      {next==='FAILED'&&<><label htmlFor="shipment-reason">Lý do giao thất bại</label><input id="shipment-reason" required minLength={5} maxLength={500} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/></>}
      <button type="submit" disabled={busy}>Lưu trạng thái</button><button type="button" disabled={busy} onClick={()=>setSelected(null)}>Hủy</button></form></section>}
    <section className="management-section"><h2>Danh sách vận đơn</h2><label htmlFor="shipment-filter">Trạng thái vận chuyển</label><select id="shipment-filter" value={filter} onChange={e=>{setPage(1);setFilter(e.target.value)}}><option value="">Tất cả</option>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
      {loading&&<p role="status">Đang tải vận đơn…</p>}{data&&!data.shipments.length&&<p className="management-empty">Chưa có vận đơn phù hợp.</p>}
      {data&&data.shipments.length>0&&<div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Vận đơn</th><th>Nguồn</th><th>Hãng</th><th>Trạng thái</th><th>Bằng chứng</th><th>Thao tác</th></tr></thead><tbody>{data.shipments.map(row=><tr key={row.id}>
        <td data-label="Vận đơn">{row.trackingCode}</td><td data-label="Nguồn">{row.shipmentType} · {row.sourceCode}</td><td data-label="Hãng">{row.carrierName}</td><td data-label="Trạng thái"><span>{labels[row.status]??row.status}</span>{row.failureReason&&<p>{row.failureReason}</p>}</td><td data-label="Bằng chứng">{row.proofUrl??'Chưa có'}</td><td data-label="Thao tác">{nextStatuses(row).length>0&&<button type="button" disabled={busy} onClick={()=>{setSelected(row);setNext(nextStatuses(row)[0]);setProof('');setReason('');}}>Cập nhật</button>}</td>
      </tr>)}</tbody></table></div>}
      {data&&data.total>20&&<nav className="management-pagination" aria-label="Phân trang vận đơn"><button disabled={page<=1||loading} onClick={()=>setPage(page-1)}>Trang trước</button><span>Trang {page} / {Math.ceil(data.total/20)}</span><button disabled={page*20>=data.total||loading} onClick={()=>setPage(page+1)}>Trang sau</button></nav>}
    </section></main>;
}
