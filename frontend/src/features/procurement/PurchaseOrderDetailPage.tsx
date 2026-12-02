import {useEffect,useRef,useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {getSession} from '../auth/auth.api';
import {purchaseDetail,purchaseMoney,purchaseStatuses,submitPurchase,cancelApprovedPurchase,type PurchaseDetail} from './procurement.api';
import './procurement.css';
import {ApiRequestError} from '../../services/http-client';
export default function PurchaseOrderDetailPage(){
  const {id=''}=useParams();const [data,setData]=useState<PurchaseDetail|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[success,setSuccess]=useState(''),[retry,setRetry]=useState(0);
  const [cancelReason,setCancelReason]=useState('');
  const running=useRef(false),operation=useRef<{fingerprint:string;key:string}|null>(null);
  useEffect(()=>{let active=true;setLoading(true);setData(null);setError('');
    purchaseDetail(id).then(value=>{if(active)setData(value)}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không thể tải đơn nhập.');}).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[id,retry]);
  async function submit(){if(!data||running.current)return;running.current=true;setBusy(true);setError('');setSuccess('');
    try{const fingerprint=`${id}:${data.version}`;if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
      const session=await getSession();const result=await submitPurchase(id,data.version,session.csrfToken,operation.current.key);
      setSuccess(`Đã trình ${result.approvalUseCase==='UC50'?'Quản lý':'Chủ cửa hàng'} duyệt. Chưa gửi nhà cung cấp.`);setRetry(value=>value+1);
    }catch(cause){setError(cause instanceof ApiRequestError&&cause.status===409
      ?`${cause.message} Kiểm tra trạng thái nhà cung cấp, sản phẩm và phiên bản đơn trước khi thử lại.`
      :cause instanceof Error?cause.message:'Không thể trình duyệt.');}finally{running.current=false;setBusy(false);}
  }
  async function cancel(event:React.FormEvent){event.preventDefault();if(!data||running.current)return;running.current=true;setBusy(true);setError('');setSuccess('');try{
    const input={expectedVersion:data.version,reason:cancelReason.trim()},fingerprint=JSON.stringify({action:'CANCEL_APPROVED',id,...input});if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
    const session=await getSession();await cancelApprovedPurchase(id,input,session.csrfToken,operation.current.key);setSuccess('Đã hủy đơn và giải phóng cam kết ngân sách.');setRetry(value=>value+1);
  }catch(cause){setError(cause instanceof Error?cause.message:'Không thể hủy đơn.');}finally{running.current=false;setBusy(false);}}
  return <main className="management-main purchase-order-page"><h1>Chi tiết đơn nhập{data?` · ${data.code}`:''}</h1><Link to="/management/purchase-orders">Danh sách đơn nhập</Link>
    {loading&&<p role="status">Đang tải đơn nhập…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{success&&<p role="status" className="form-success">{success}</p>}
    <button disabled={busy||loading} onClick={()=>setRetry(value=>value+1)}>Tải lại</button>
    {data&&<><section className="management-section"><dl className="purchase-order-summary"><dt>Nhà cung cấp</dt><dd>{data.supplier}</dd><dt>Trạng thái</dt><dd>{purchaseStatuses[data.status]??data.status}</dd><dt>Tổng dự kiến</dt><dd>{purchaseMoney(data.total)}</dd><dt>Phiên bản</dt><dd>{data.version}</dd></dl>
      {data.approval&&<p>Yêu cầu duyệt #{data.approval.id}: {data.approval.status} · {data.approval.approvalUseCase==='UC50'?'Quản lý':data.approval.approvalUseCase==='UC58'?'Chủ cửa hàng':'Chưa có tuyến duyệt trong dữ liệu gốc'}.</p>}
      {data.status==='DRAFT'&&<button className="primary-button" disabled={busy||loading} onClick={submit}>{busy?'Đang trình…':'Trình duyệt đơn nhập'}</button>}
      {data.status==='SUBMITTED'&&<p>Đang chờ quyết định duyệt. Đơn chưa được gửi nhà cung cấp.</p>}
      {data.status==='APPROVED'&&<form className="management-form" onSubmit={cancel}><p>Chỉ hủy khi chưa gửi nhà cung cấp, chưa nhận hàng và không có thanh toán, công nợ hoặc vận chuyển liên quan.</p><label htmlFor="cancel-approved-reason">Lý do hủy đơn đã duyệt</label><textarea id="cancel-approved-reason" required minLength={5} maxLength={1000} disabled={busy} value={cancelReason} onChange={e=>setCancelReason(e.target.value)}/><button disabled={busy||cancelReason.trim().length<5}>Hủy đơn và giải phóng ngân sách</button></form>}
    </section><section className="management-section"><h2>Dòng hàng · {data.lines.length}</h2><div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Sản phẩm</th><th>Số lượng đặt</th><th>Đã nhận</th><th>Giá nhập đã lưu</th><th>Thành tiền</th></tr></thead><tbody>{data.lines.map(line=><tr key={line.id}>
      <td data-label="Sản phẩm">{line.sku}<br/>{line.name}</td><td data-label="Số lượng đặt">{line.quantity}</td><td data-label="Đã nhận">{line.received}</td><td data-label="Giá nhập đã lưu">{purchaseMoney(line.unitCost)}</td><td data-label="Thành tiền">{purchaseMoney(line.total)}</td>
    </tr>)}</tbody></table></div></section></>}
  </main>;
}
