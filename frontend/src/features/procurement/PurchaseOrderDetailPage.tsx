import {useEffect,useRef,useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {getSession} from '../auth/auth.api';
import {purchaseDetail,purchaseMoney,purchaseStatuses,submitPurchase,cancelApprovedPurchase,cancelDraftPurchase,recordSupplierSend,type PurchaseDetail} from './procurement.api';
import './procurement.css';
import {ApiRequestError} from '../../services/http-client';
import {useOptionalSession} from '../auth/session-context';
export default function PurchaseOrderDetailPage(){
  const {id=''}=useParams();return <PurchaseOrderDetail key={id} id={id}/>;
}
function PurchaseOrderDetail({id}:{id:string}){
  const handleAuthError=useOptionalSession()?.handleAuthError;
  const [data,setData]=useState<PurchaseDetail|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [needsReview,setNeedsReview]=useState(false);
  const [error,setError]=useState(''),[success,setSuccess]=useState(''),[retry,setRetry]=useState(0);
  const [cancelReason,setCancelReason]=useState('');
  const [sendChannel,setSendChannel]=useState(''),[sendReference,setSendReference]=useState(''),[sendEvidence,setSendEvidence]=useState(''),[sentAt,setSentAt]=useState('');
  const running=useRef(false),operation=useRef<{fingerprint:string;key:string}|null>(null);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false};},[]);
  useEffect(()=>{let active=true;setLoading(true);setData(null);setError('');
    purchaseDetail(id).then(value=>{if(active){setData(value);setNeedsReview(false);}}).catch(cause=>{if(active&&!handleAuthError?.(cause))setError(cause instanceof Error?cause.message:'Không thể tải đơn nhập.');}).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[id,retry,handleAuthError]);
  function failed(cause:unknown,message:string){
    if(!mounted.current||handleAuthError?.(cause))return;
    const uncertain=!(cause instanceof ApiRequestError)||cause.status===409||cause.status>=500;
    setNeedsReview(uncertain);
    const display=uncertain&&!(cause instanceof ApiRequestError)?'Chưa nhận được kết quả thao tác.':message;
    setError(uncertain?`${display} Tải lại đơn để kiểm tra kết quả trước khi thực hiện tiếp. Không tự gửi lại thao tác.`:display);
  }
  async function submit(){if(!data||running.current||loading||needsReview)return;running.current=true;setBusy(true);setError('');setSuccess('');
    try{const fingerprint=`${id}:${data.version}`;if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
      const session=await getSession();if(!mounted.current)return;const result=await submitPurchase(id,data.version,session.csrfToken,operation.current.key);if(!mounted.current)return;
      setNeedsReview(true);setSuccess(`Đã trình ${result.approvalUseCase==='UC50'?'Quản lý':'Chủ cửa hàng'} duyệt. Chưa gửi nhà cung cấp.`);setRetry(value=>value+1);
    }catch(cause){failed(cause,cause instanceof ApiRequestError&&cause.status===409
      ?`${cause.message} Kiểm tra trạng thái nhà cung cấp, sản phẩm và phiên bản đơn trước khi thử lại.`
      :cause instanceof Error?cause.message:'Không thể trình duyệt.');}finally{running.current=false;if(mounted.current)setBusy(false);}
  }
  async function cancel(event:React.FormEvent){event.preventDefault();if(!data||running.current||loading||needsReview||!['DRAFT','APPROVED'].includes(data.status))return;running.current=true;setBusy(true);setError('');setSuccess('');try{
    const draft=data.status==='DRAFT';
    const input={expectedVersion:data.version,reason:cancelReason.trim()},fingerprint=JSON.stringify({action:draft?'CANCEL_DRAFT':'CANCEL_APPROVED',id,...input});if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
    const session=await getSession();if(!mounted.current)return;await (draft?cancelDraftPurchase:cancelApprovedPurchase)(id,input,session.csrfToken,operation.current.key);if(!mounted.current)return;setNeedsReview(true);setSuccess(draft?'Đã hủy bản nháp. Lý do và dòng hàng được giữ trong hồ sơ.':'Đã hủy đơn và giải phóng cam kết ngân sách.');setRetry(value=>value+1);
  }catch(cause){failed(cause,cause instanceof Error?cause.message:'Không thể hủy đơn.');}finally{running.current=false;if(mounted.current)setBusy(false);}}
  async function recordSend(event:React.FormEvent){event.preventDefault();if(!data||running.current||loading||needsReview)return;running.current=true;setBusy(true);setError('');setSuccess('');try{
    const input={expectedVersion:data.version,channel:sendChannel,reference:sendReference.trim(),evidenceUrl:sendEvidence.trim(),sentAt:new Date(sentAt).toISOString()};
    const fingerprint=JSON.stringify({action:'RECORD_SUPPLIER_SEND',id,...input});if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
    const session=await getSession();if(!mounted.current)return;await recordSupplierSend(id,input,session.csrfToken,operation.current.key);if(!mounted.current)return;setNeedsReview(true);setSuccess('Đã ghi nhận gửi thủ công. Không trừ thêm ngân sách.');setRetry(value=>value+1);
  }catch(cause){failed(cause,cause instanceof ApiRequestError&&cause.status===409?`${cause.message} Tải lại để kiểm tra trạng thái, phiên bản và quyết định duyệt.`:cause instanceof ApiRequestError&&cause.status===400?`${cause.message} Kiểm tra kênh, mã tham chiếu và URL HTTPS. Thời điểm gửi phải từ lúc được duyệt đến hiện tại.`:cause instanceof Error?cause.message:'Không thể ghi nhận gửi.');}finally{running.current=false;if(mounted.current)setBusy(false);}}
  return <main className="management-main purchase-order-page"><h1>Chi tiết đơn nhập{data?` · ${data.code}`:''}</h1><div className="approval-actions"><Link to="/management/purchase-orders">Danh sách đơn nhập</Link><button disabled={busy||loading} onClick={()=>setRetry(value=>value+1)}>Tải lại</button></div>
    {loading&&<p role={success?undefined:'status'}>Đang tải đơn nhập…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{success&&<p role="status" className="form-success">{success}</p>}
    {data&&<><section className="management-section"><dl className="purchase-order-summary"><dt>Nhà cung cấp</dt><dd>{data.supplier}</dd><dt>Trạng thái</dt><dd>{purchaseStatuses[data.status]??data.status}</dd><dt>Tổng dự kiến</dt><dd>{purchaseMoney(data.total)}</dd><dt>Phiên bản</dt><dd>{data.version}</dd></dl>
      <p><Link to={`/management/goods-receipts?purchaseOrderId=${data.id}`}>Đối chiếu nhận hàng & QC</Link></p>
      {['RECEIVED','CLOSED'].includes(data.status)&&<p><Link to={`/management/purchase-closures?purchaseOrderId=${data.id}`}>Đối soát và đóng PO</Link></p>}
      {data.status==='CANCELED'&&<section aria-labelledby="po-cancellation-title"><h2 id="po-cancellation-title">Thông tin hủy đơn</h2>
        {data.cancellation?<dl className="purchase-order-summary"><dt>Hình thức</dt><dd>{data.cancellation.kind==='DRAFT'?'Hủy bản nháp':'Hủy đơn đã duyệt'}</dd>
          <dt>Lý do</dt><dd className="purchase-cancellation-reason">{data.cancellation.reason}</dd><dt>Ghi nhận bởi</dt><dd>Tài khoản #{data.cancellation.actorId}</dd>
          <dt>Ghi nhận lúc</dt><dd>{new Date(data.cancellation.recordedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</dd></dl>
          :<p className="management-empty">Chưa có thông tin chi tiết về lần hủy này.</p>}
      </section>}
      {data.approval&&<p>Yêu cầu duyệt #{data.approval.id}: {data.approval.status} · {data.approval.approvalUseCase==='UC50'?'Quản lý':data.approval.approvalUseCase==='UC58'?'Chủ cửa hàng':'Chưa có tuyến duyệt trong dữ liệu gốc'}.</p>}
      {data.status==='DRAFT'&&<div className="approval-actions"><button className="primary-button" disabled={busy||loading||needsReview} onClick={submit}>{busy?'Đang trình…':'Trình duyệt đơn nhập'}</button>{!busy&&!loading&&!needsReview&&<Link to={`/management/purchase-orders/${id}/edit`}>Sửa bản nháp</Link>}</div>}
      {data.status==='DRAFT'&&<details className="purchase-draft-cancel"><summary>Hủy bản nháp</summary><form className="management-form" onSubmit={cancel}>
        <p>Ghi rõ lý do ngừng xử lý đơn nhập này.</p><label htmlFor="cancel-draft-reason">Lý do hủy đơn nháp</label>
        <textarea id="cancel-draft-reason" required minLength={5} maxLength={1000} disabled={busy} value={cancelReason} onChange={e=>setCancelReason(e.target.value)}/>
        <button className="secondary-button" disabled={busy||loading||needsReview||cancelReason.trim().length<5}>Hủy đơn nháp</button>
      </form></details>}
      {data.status==='SUBMITTED'&&<p>Đang chờ quyết định duyệt. Đơn chưa được gửi nhà cung cấp.</p>}
      {data.status==='APPROVED'&&<form className="management-form" onSubmit={recordSend}><h2>Ghi nhận gửi thủ công cho NCC</h2><p>Gửi đơn qua kênh của bạn trước, rồi ghi nhận bằng chứng tại đây. Thao tác này không tự gửi email hay gọi cổng nhà cung cấp.</p>
        <p>Phê duyệt lúc: {data.approvedAt?new Date(data.approvedAt).toLocaleString('vi-VN'):'Chưa có thời điểm hợp lệ'}.</p>
        <label htmlFor="supplier-send-channel">Kênh đã gửi</label><select id="supplier-send-channel" required disabled={busy} value={sendChannel} onChange={e=>setSendChannel(e.target.value)}><option value="">Chọn kênh</option><option value="EMAIL">Email bên ngoài ứng dụng</option><option value="SUPPLIER_PORTAL">Cổng nhà cung cấp</option><option value="IN_PERSON">Bàn giao trực tiếp</option></select>
        <label htmlFor="supplier-send-reference">Mã tham chiếu gửi</label><input id="supplier-send-reference" required minLength={5} maxLength={160} disabled={busy} value={sendReference} onChange={e=>setSendReference(e.target.value)}/>
        <label htmlFor="supplier-send-time">Thời điểm thực tế đã gửi</label><input id="supplier-send-time" type="datetime-local" step="0.001" required disabled={busy} value={sentAt} onChange={e=>{setSentAt(e.target.value);setError('');}}/>
        <label htmlFor="supplier-send-evidence">URL bằng chứng gửi (HTTPS)</label><input id="supplier-send-evidence" type="url" required maxLength={1000} disabled={busy} value={sendEvidence} onChange={e=>setSendEvidence(e.target.value)}/>
        <button className="primary-button" disabled={busy||loading||needsReview||!sendChannel||sendReference.trim().length<5||!sentAt||!sendEvidence.trim()}>{busy?'Đang ghi nhận…':'Ghi nhận đã gửi NCC'}</button>
      </form>}
      {data.status==='APPROVED'&&<form className="management-form" onSubmit={cancel}><p>Chỉ hủy khi chưa gửi nhà cung cấp, chưa nhận hàng và không có thanh toán, công nợ hoặc vận chuyển liên quan.</p><label htmlFor="cancel-approved-reason">Lý do hủy đơn đã duyệt</label><textarea id="cancel-approved-reason" required minLength={5} maxLength={1000} disabled={busy} value={cancelReason} onChange={e=>setCancelReason(e.target.value)}/><button disabled={busy||loading||needsReview||cancelReason.trim().length<5}>Hủy đơn và giải phóng ngân sách</button></form>}
    </section>{data.transmission&&<section className="management-section"><h2>Chứng từ gửi đã ghi nhận</h2><p>Ghi nhận thủ công; ứng dụng không xác minh việc chuyển phát hoặc nội dung URL.</p><dl className="purchase-order-summary"><dt>Kênh gửi</dt><dd>{data.transmission.channel==='EMAIL'?'Email bên ngoài ứng dụng':data.transmission.channel==='SUPPLIER_PORTAL'?'Cổng nhà cung cấp':'Bàn giao trực tiếp'}</dd><dt>Mã tham chiếu</dt><dd>{data.transmission.reference}</dd><dt>Thời điểm đã gửi</dt><dd>{new Date(data.transmission.sentAt).toLocaleString('vi-VN')}</dd><dt>Ghi nhận bởi</dt><dd>{data.transmission.recordedBy}</dd><dt>Ghi nhận lúc</dt><dd>{new Date(data.transmission.recordedAt).toLocaleString('vi-VN')}</dd><dt>Kỳ đã cam kết ngân sách</dt><dd>{data.transmission.budgetPeriod}</dd></dl>
      <a href={data.transmission.evidenceUrl} target="_blank" rel="noopener noreferrer">Mở bằng chứng gửi NCC</a><details><summary>Nội dung được ghi nhận theo bản duyệt</summary><p>{data.transmission.purchaseOrderCode} · {data.transmission.supplier.name} · {purchaseMoney(data.transmission.total)}</p><ul>{data.transmission.lines.map(line=><li key={line.productId}>{line.sku} · {line.name} · {line.quantity} × {purchaseMoney(line.unitCost)}</li>)}</ul></details>
      {data.status==='SENT'&&<Link to={`/management/shipments?${new URLSearchParams({shipmentType:'INBOUND',sourceId:id})}`}>Theo dõi vận chuyển nhập</Link>}
    </section>}<section className="management-section"><h2>Dòng hàng · {data.lines.length}</h2><div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Sản phẩm</th><th>Số lượng đặt</th><th>Đã nhận</th><th>Giá nhập đã lưu</th><th>Thành tiền</th></tr></thead><tbody>{data.lines.map(line=><tr key={line.id}>
      <td data-label="Sản phẩm">{line.sku}<br/>{line.name}</td><td data-label="Số lượng đặt">{line.quantity}</td><td data-label="Đã nhận">{line.received}</td><td data-label="Giá nhập đã lưu">{purchaseMoney(line.unitCost)}</td><td data-label="Thành tiền">{purchaseMoney(line.total)}</td>
    </tr>)}</tbody></table></div></section></>}
  </main>;
}
