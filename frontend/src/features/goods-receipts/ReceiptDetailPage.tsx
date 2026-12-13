import {useEffect,useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {receiptDetail,type ReceiptDetail,type ReceiptItem} from './goods-receipts.api';
import ReceiptQcForm from './ReceiptQcForm';
import {purchaseMoney} from '../procurement/procurement.api';
import './goods-receipts.css';
export default function ReceiptDetailPage(){
  const {id=''}=useParams(),[page,setPage]=useState(1),[data,setData]=useState<ReceiptDetail|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,setRevision]=useState(0);
  const [selected,setSelected]=useState<ReceiptItem|null>(null),[notice,setNotice]=useState('');
  useEffect(()=>{setSelected(null);setNotice('');setPage(1)},[id]);
  useEffect(()=>{let active=true;setLoading(true);setData(null);setError('');receiptDetail(id,page).then(v=>{if(active)setData(v)}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không tải được phiếu nhận.')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false};},[id,page,revision]);
  return <main className="management-main receipt-page"><h1>Phiếu nhận hàng{data?` · ${data.receipt.code}`:''}</h1><div className="receipt-actions"><Link to={data?.receipt.purchaseOrderId?`/management/goods-receipts?purchaseOrderId=${data.receipt.purchaseOrderId}`:'/management/goods-receipts'}>Hồ sơ nhận theo PO</Link><button disabled={loading} onClick={()=>setRevision(v=>v+1)}>Tải lại phiếu</button></div>
    {loading&&<p role="status">Đang tải phiếu nhận…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{notice&&<p role="status" className="form-success">{notice}</p>}
    {data&&<><section className="management-section"><h2>Kết quả QC đã ghi nhận</h2><p>{data.receipt.qcStatus} · {new Date(data.receipt.receivedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</p><p>Số liệu QC là lịch sử nhận hàng. Hàng bị loại chưa xử lý vẫn cách ly; xem hồ sơ xử lý riêng để biết phần đã trả NCC hoặc tiêu hủy. QC bổ sung chỉ xử lý hàng đang chờ; công nợ được đối soát riêng.</p>
      <div className="management-table-scroll"><table className="management-table receipt-table"><thead><tr><th>Sản phẩm</th><th>Thực nhận</th><th>Đạt</th><th>Bị loại</th><th>Chờ QC</th><th>Giá nhập</th><th>Ghi chú</th></tr></thead><tbody>{data.items.map(l=><tr key={l.id}><td data-label="Sản phẩm">{l.sku}<span>{l.name}</span>{l.kind==='VEHICLE'&&<span>{l.vehicleCount} số khung được ghi nhận</span>}</td><td data-label="Thực nhận">{l.received}</td><td data-label="Đạt">{l.accepted}</td><td data-label="Bị loại">{l.rejected}</td><td data-label="Chờ QC">{l.pending}</td><td data-label="Giá nhập">{l.unitCost===null?'Chưa có':purchaseMoney(l.unitCost)}</td><td data-label="Ghi chú">{l.note??'Không có ghi chú'}</td></tr>)}</tbody></table></div></section>
      <nav className="management-pagination" aria-label="Phân trang dòng phiếu nhận"><button disabled={loading||page<=1} onClick={()=>setPage(p=>p-1)}>Trang trước</button><span>Trang {page} · {data.total} dòng</span><button disabled={loading||page*20>=data.total} onClick={()=>setPage(p=>p+1)}>Trang sau</button></nav>
      {data.items.filter(l=>l.rejected>0).map(l=><p key={l.id}><Link to={`/management/receipt-dispositions?receiptId=${id}&itemId=${l.id}`}>Xử lý hàng bị loại · {l.sku}</Link></p>)}
      {!selected&&data.items.filter(l=>l.pending>0).map(l=><p key={l.id}><button onClick={()=>{setNotice('');setSelected(l)}}>Kiểm định hàng chờ · {l.sku}</button></p>)}
      {selected&&<ReceiptQcForm key={selected.id} receiptId={id} item={selected} onCancel={()=>setSelected(null)} onDone={()=>{setSelected(null);setNotice('Đã lưu QC bổ sung. Không nhập tồn vật lý lần nữa.');setRevision(v=>v+1)}}/>}</>}
    </main>;
}
