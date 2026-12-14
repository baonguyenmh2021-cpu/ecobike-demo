import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {requestJson,ApiRequestError} from '../../services/http-client';
import {getSession} from '../auth/auth.api';
import {useOptionalSession} from '../auth/session-context';
import {purchaseMoney} from './procurement.api';
import './procurement.css';
type Confirmation={id:string;actorId:string;confirmedAt:string;valid:boolean;evidence:{snapshot:string;version:number;reference:string;evidenceUrl:string;reason:string}|null};
type Source={po:{id:string;code:string;supplier:string;status:string;version:number;total:string};snapshot:string;blockers:string[];receipts:{id:string;code:string;acceptedValue:string|null;debtId:string|null;paid:string|null}[];confirmation:Confirmation|null;canConfirm:boolean;canClose:boolean;closed:{closedAt:string;reason:string}|null};
type Queue={page:number;pageSize:number;total:number;rows:{id:string;code:string;supplier:string;status:string}[]};
const warnings:Record<string,string>={PO_NOT_READY:'PO chưa ở trạng thái nhận đủ hoặc thiếu thông tin duyệt.',INCOMPLETE_RECEIPT:'Số lượng nhận chưa khớp đầy đủ với PO.',PRICE_RECONCILIATION_REQUIRED:'Giá hoặc tổng tiền cần đối soát riêng.',PENDING_QC:'Còn hàng chờ QC.',MISSING_COST:'Thiếu giá nhập có căn cứ.',LIABILITY_NOT_SETTLED:'Công nợ chưa ghi nhận đủ hoặc chưa thanh toán đủ.',MISSING_LIABILITY_PROOF:'Thiếu chứng từ ghi nợ khớp lượng QC đạt.',UNRESOLVED_REJECTED_STOCK:'Hàng bị loại chưa được xử lý hết.',MISSING_DISPOSITION_PROOF:'Thiếu bằng chứng xử lý hàng bị loại.',PAYMENT_PROOF_INVALID:'Chứng từ thanh toán chưa khớp khoản chi đã hạch toán.',EXISTING_PO_DEBT:'Có công nợ toàn PO cần đối soát trước.',RECEIPT_REQUIRES_RECONCILIATION:'Dữ liệu nhận/QC chưa khớp nguồn.',DEBT_REQUIRES_RECONCILIATION:'Sổ thanh toán chưa khớp công nợ.'};
export default function PurchaseClosurePage(){const [params]=useSearchParams();const id=params.get('purchaseOrderId')??'',page=Number(params.get('page')??1);return <Closure key={`${id}:${page}`} id={id} page={page}/>;}
function Closure({id,page}:{id:string;page:number}){
 const handleAuthError=useOptionalSession()?.handleAuthError;
 const [source,setSource]=useState<Source|null>(null),[queue,setQueue]=useState<Queue|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState(''),[reload,setReload]=useState(0);
 const [reference,setReference]=useState(''),[url,setUrl]=useState(''),[reason,setReason]=useState('');
 const [pending,setPending]=useState<{path:string;body:unknown;key:string}|null>(null),[review,setReview]=useState(false);
 const mounted=useRef(true),running=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{let live=true;setLoading(true);setError('');
  if(id&&!/^[1-9]\d{0,18}$/.test(id)||!Number.isSafeInteger(page)||page<1||page>999999){setError('Mã nguồn hoặc trang không hợp lệ.');setLoading(false);return;}
  requestJson<Source|Queue>(id?`/purchase-closures/${id}`:`/purchase-closures?page=${page}`).then(data=>{if(live){if(id)setSource(data as Source);else setQueue(data as Queue);setReview(false);}}).catch(cause=>{if(live&&!handleAuthError?.(cause))setError(cause instanceof Error?cause.message:'Không thể tải đối soát PO.');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};
 },[id,page,reload,handleAuthError]);
 async function write(intent:{path:string;body:unknown;key:string}){
  if(running.current)return;running.current=true;setBusy(true);setError('');setSuccess('');
  try{const s=await getSession();if(!mounted.current)return;await requestJson(intent.path,{method:'POST',headers:{'X-CSRF-Token':s.csrfToken,'Idempotency-Key':intent.key},body:JSON.stringify(intent.body)});if(!mounted.current)return;setPending(null);setReason('');setReference('');setUrl('');setReview(true);setSuccess(intent.path.endsWith('/close')?'Đã đóng PO. Lịch sử nhận hàng, công nợ và ngân sách được giữ nguyên.':'Đã xác nhận đối soát. Kho kiểm tra và đóng PO theo đúng nguồn này.');setReload(v=>v+1);
  }catch(cause){if(!mounted.current||handleAuthError?.(cause))return;const unknown=!(cause instanceof ApiRequestError)||cause.status>=500;if(unknown){setPending(intent);setError('Chưa xác định kết quả. Tải lại để xem trạng thái hoặc thử lại đúng thao tác đã gửi.');}else{setPending(null);setReview(cause.status===409);setError(cause.status===409?'Nguồn hoặc xác nhận đã thay đổi. Tải lại và đối soát trước khi tiếp tục.':cause.message);}}
  finally{running.current=false;if(mounted.current)setBusy(false);}
 }
 function submit(e:FormEvent){e.preventDefault();if(!source||loading||busy||review||pending||source.blockers.length||source.po.status!=='RECEIVED')return;const confirm=source.canConfirm;
  if(!confirm&&(!source.canClose||!source.confirmation?.valid||source.confirmation.evidence?.snapshot!==source.snapshot||source.confirmation.evidence?.version!==source.po.version))return;
  const body={expectedSnapshot:source.snapshot,expectedVersion:source.po.version,reason:reason.trim(),...(confirm?{reference:reference.trim(),evidenceUrl:url.trim()}:{confirmationId:source.confirmation!.id})};void write({path:`/purchase-closures/${id}/${confirm?'confirm':'close'}`,body,key:crypto.randomUUID()});
 }
 const ready=source?.confirmation?.valid&&source?.confirmation?.evidence?.snapshot===source?.snapshot&&source?.confirmation?.evidence?.version===source?.po.version;
 return <main className="management-main purchase-order-page"><h1>Đối soát và đóng PO</h1><p>Nhận đủ, hoàn tất QC và xử lý hàng bị loại; kế toán xác nhận công nợ khớp và đã thanh toán đủ trước khi Kho đóng PO.</p>
  <div className="approval-actions"><Link to="/management/purchase-closures">Danh sách PO nhận đủ</Link><button disabled={busy||loading} onClick={()=>setReload(v=>v+1)}>Tải lại đối soát</button></div>
  {loading&&<p role="status">Đang đối soát PO…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{success&&<p role="status" className="form-success">{success}</p>}
  {pending&&<section className="management-section"><h2>Thao tác chưa rõ kết quả</h2><p>Nội dung và khóa thao tác ban đầu được giữ nguyên. Không gửi một xác nhận khác trong lúc chờ đối chiếu.</p><button disabled={busy||loading} onClick={()=>void write(pending)}>Thử lại đúng thao tác</button></section>}
  {queue&&!loading&&<section className="management-section"><h2>PO nhận đủ hoặc đã đóng</h2>{queue.rows.length?<ul>{queue.rows.map(p=><li key={p.id}><Link to={`?purchaseOrderId=${p.id}`}>{p.code} · {p.supplier} · {p.status==='CLOSED'?'Đã đóng':'Đã nhận đủ'}</Link></li>)}</ul>:<p>Chưa có PO phù hợp.</p>}<div className="approval-actions">{page>1&&<Link to={`?page=${page-1}`}>Trang trước</Link>}<span>Trang {page} · {queue.total} PO</span>{page*queue.pageSize<queue.total&&<Link to={`?page=${page+1}`}>Trang sau</Link>}</div></section>}
  {source&&!loading&&<><section className="management-section"><h2>{source.po.code}</h2><dl className="purchase-order-summary"><dt>Nhà cung cấp</dt><dd>{source.po.supplier}</dd><dt>Trạng thái</dt><dd>{source.po.status==='CLOSED'?'Đã đóng':source.po.status==='RECEIVED'?'Đã nhận đủ':source.po.status}</dd><dt>Tổng PO</dt><dd>{purchaseMoney(source.po.total)}</dd></dl>
   <h3>Phiếu nhận và nghĩa vụ đã ghi nhận</h3><ul>{source.receipts.map(r=><li key={r.id}>{r.code} · QC đạt: {r.acceptedValue===null?'Chưa xác định':purchaseMoney(r.acceptedValue)} · Đã thanh toán: {r.paid===null?'Chưa ghi nợ':purchaseMoney(r.paid)}</li>)}</ul>
   {source.po.status==='CLOSED'?<p>{source.closed?`Đã đóng lúc ${new Date(source.closed.closedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}. ${source.closed.reason}`:'PO có trạng thái đã đóng nhưng chưa có bằng chứng đóng từ quy trình này.'}</p>:source.blockers.length?<><h3>Cần xử lý trước khi đóng</h3><ul>{source.blockers.map(b=><li key={b}>{warnings[b]??'Nguồn cần đối soát; chưa được đóng PO.'}</li>)}</ul></>:<p>Kiểm tra nguồn hiện tại: đủ điều kiện đối soát.</p>}
  </section>
  {source.confirmation&&<section className="management-section"><h2>Xác nhận kế toán</h2>{source.confirmation.evidence?<p>{source.confirmation.evidence.reference} · {source.confirmation.evidence.reason}</p>:<p>Chưa có bằng chứng xác nhận hợp lệ; cần kế toán đối soát lại. Lịch sử gốc được giữ nguyên.</p>}<p>{ready?'Xác nhận còn khớp nguồn hiện tại.':source.po.status==='CLOSED'?'Xác nhận gốc được giữ trong lịch sử đóng PO.':'Nguồn đã thay đổi; cần kế toán đối soát và xác nhận lại.'}</p></section>}
  {source.po.status==='RECEIVED'&&<form className="management-form management-section purchase-closure-form" onSubmit={submit}><h2>{source.canConfirm?'Kế toán xác nhận đối soát':'Kho đóng PO'}</h2><p>Xác nhận không ghi thêm khoản chi, không giải phóng hoặc trừ thêm ngân sách.</p><fieldset disabled={busy||Boolean(pending)||loading||review||source.blockers.length>0||!source.canConfirm&&!ready}>
   {source.canConfirm&&<><label htmlFor="closure-reference">Mã chứng từ đối soát</label><input id="closure-reference" required minLength={5} maxLength={160} value={reference} onChange={e=>setReference(e.target.value)}/><label htmlFor="closure-url">URL bằng chứng HTTPS</label><input id="closure-url" type="url" required maxLength={1000} value={url} onChange={e=>setUrl(e.target.value)}/></>}
   <label htmlFor="closure-reason">Lý do xác nhận</label><textarea id="closure-reason" required minLength={5} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/><button className="primary-button" disabled={reason.trim().length<5}>{busy?'Đang xử lý…':source.canConfirm?'Xác nhận công nợ đã đối soát và thanh toán đủ':'Đóng PO đã đối soát'}</button>
  </fieldset></form>}
  </>}
 </main>;
}
