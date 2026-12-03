import {useEffect,useState,type FormEvent} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {inspectReceipts,type ReceiptInspection} from './goods-receipts.api';
import {purchaseStatuses} from '../procurement/procurement.api';
import ReceiptForm from './ReceiptForm';
import './goods-receipts.css';
export default function GoodsReceiptsPage(){
  const [params,setParams]=useSearchParams(),id=params.get('purchaseOrderId')??'',rawPage=params.get('page')??'1',page=/^[1-9]\d{0,5}$/.test(rawPage)?Number(rawPage):1;
  const [search,setSearch]=useState(id),[data,setData]=useState<ReceiptInspection|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0),[created,setCreated]=useState('');
  useEffect(()=>{let active=true;setData(null);setError('');setSearch(id);setLoading(false);if(!id)return()=>{active=false};
    if(!/^[1-9]\d{0,18}$/.test(id)||BigInt(id)>9223372036854775807n){setError('ID đơn nhập không hợp lệ.');return()=>{active=false};}
    setLoading(true);inspectReceipts(id,page).then(v=>{if(active)setData(v)}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không tải được hồ sơ nhận hàng.')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false};
  },[id,page,revision]);
  function inspect(event:FormEvent){event.preventDefault();setCreated('');setParams({purchaseOrderId:search.trim()});}
  const canReceive=data&&data.source.approvedAt&&['SENT','PARTIALLY_RECEIVED'].includes(data.source.status)&&data.lines.some(l=>BigInt(l.remaining)>0n);
  return <main className="management-main receipt-page"><h1>Nhận hàng & kiểm định</h1><p>Đối chiếu đơn nhập, số đã nhận và tồn cách ly trước khi ghi một đợt hàng.</p>
    <form className="management-form receipt-search" onSubmit={inspect}><label htmlFor="receipt-po">ID đơn nhập</label><input id="receipt-po" inputMode="numeric" pattern="[1-9][0-9]*" required maxLength={19} value={search} onChange={e=>setSearch(e.target.value)}/><button disabled={loading}>Tra cứu đơn nhập</button></form>
    {loading&&<p role="status">Đang tải hồ sơ nhận hàng…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
    {created&&<p role="status" className="form-success">Đã nhập kho. <Link to={`/management/goods-receipts/${created}`}>Xem phiếu vừa ghi nhận</Link></p>}
    {data&&<><section className="management-section"><div className="receipt-actions"><h2>{data.source.code} · {purchaseStatuses[data.source.status]??data.source.status}</h2><button disabled={loading} onClick={()=>{setCreated('');setRevision(v=>v+1)}}>Tải lại hồ sơ</button></div><p>{data.source.supplier} · Phiên bản {data.source.version}</p>
      {!canReceive&&<p>Chưa thể nhận thêm: cần đơn đã gửi hoặc đang nhận từng phần, có thời điểm duyệt và còn lượng chưa nhận.</p>}
      <div className="management-table-scroll"><table className="management-table receipt-table"><caption>Đối chiếu số lượng theo dòng PO</caption><thead><tr><th>Sản phẩm</th><th>Đặt</th><th>Đã nhận</th><th>Còn lại</th><th>Tồn vật lý</th><th>Cách ly</th><th>Khả dụng</th></tr></thead><tbody>{data.lines.map(l=><tr key={l.id}><td data-label="Sản phẩm">{l.sku}<span>{l.name}</span></td><td data-label="Đặt">{l.ordered}</td><td data-label="Đã nhận">{l.received}</td><td data-label="Còn lại">{l.remaining}</td><td data-label="Tồn vật lý">{l.onHand??'Chưa có'}</td><td data-label="Cách ly">{l.quarantine??'Chưa có'}</td><td data-label="Khả dụng">{l.available??'Chưa có'}</td></tr>)}</tbody></table></div>
      {!data.lines.length&&<p>Đơn chưa có dòng hàng để đối chiếu.</p>}</section>
      {canReceive&&<ReceiptForm key={`${id}:${data.source.version}`} data={data} onCreated={newId=>{setCreated(newId);setRevision(v=>v+1)}}/>}
      <section className="management-section"><h2>Lịch sử nhận hàng</h2>{!data.receipts.length&&<p>Chưa có phiếu nhận trên trang này.</p>}{data.receipts.length>0&&<div className="management-table-scroll"><table className="management-table receipt-table"><thead><tr><th>Phiếu nhận</th><th>QC</th><th>Thực nhận</th><th>Đạt</th><th>Bị loại</th><th>Chờ QC</th></tr></thead><tbody>{data.receipts.map(r=><tr key={r.id}><td data-label="Phiếu nhận"><Link to={`/management/goods-receipts/${r.id}`}>{r.code}</Link><span>{new Date(r.receivedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</span></td><td data-label="QC">{r.qcStatus}</td><td data-label="Thực nhận">{r.received}</td><td data-label="Đạt">{r.accepted}</td><td data-label="Bị loại">{r.rejected}</td><td data-label="Chờ QC">{r.pending}</td></tr>)}</tbody></table></div>}
      <nav className="management-pagination" aria-label="Phân trang phiếu nhận"><button disabled={loading||page<=1} onClick={()=>setParams({purchaseOrderId:id,page:String(page-1)})}>Trang trước</button><span>Trang {page} · {data.total} phiếu</span><button disabled={loading||page*20>=data.total} onClick={()=>setParams({purchaseOrderId:id,page:String(page+1)})}>Trang sau</button></nav></section>
    </>}</main>;
}
