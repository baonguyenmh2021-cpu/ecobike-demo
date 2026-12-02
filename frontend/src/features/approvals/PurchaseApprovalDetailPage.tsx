import {useEffect,useRef,useState} from 'react';import {Link,useParams} from 'react-router-dom';
import {getSession} from '../auth/auth.api';import {ApiRequestError} from '../../services/http-client';
import {readApproval,decideApproval,type ApprovalDetail} from './approvals.api';import BudgetSummary from './BudgetSummary';
import {purchaseMoney} from '../procurement/procurement.api';import '../procurement/procurement.css';
export default function PurchaseApprovalDetailPage({large=false}:{large?:boolean}){
 const{id=''}=useParams();const[data,setData]=useState<ApprovalDetail|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const[retry,setRetry]=useState(0),[decision,setDecision]=useState(''),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
 const running=useRef(false),operation=useRef<{fingerprint:string;key:string}|null>(null);
 useEffect(()=>{let active=true;setLoading(true);setError('');setData(null);readApproval(large,id).then(value=>{if(active)setData(value)}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không thể tải yêu cầu.');}).finally(()=>{if(active)setLoading(false)});return()=>{active=false};},[large,id,retry]);
 const pending=data?.status==='SUBMITTED'&&data.order.status==='SUBMITTED';
 const stale=data&&data.requestedVersion!==data.order.version;
 const budgetBlocked=data&&(data.budget.state!=='CONFIGURED'||data.budget.projectedRemaining?.startsWith('-'));
 const blocked=!data||data.selfRequested||data.expired||stale||!pending||(decision==='APPROVED'&&budgetBlocked);
 async function submit(event:React.FormEvent){event.preventDefault();if(blocked||!data||running.current)return;running.current=true;setBusy(true);setError('');setSuccess('');
  try{const input={expectedVersion:data.order.version,decision,reason:reason.trim()},fingerprint=JSON.stringify({large,id,...input});if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};const session=await getSession();await decideApproval(large,id,input,session.csrfToken,operation.current.key);setSuccess(decision==='APPROVED'?'Đã phê duyệt và cam kết ngân sách. Chưa gửi nhà cung cấp.':'Đã từ chối. Không cam kết ngân sách.');setRetry(value=>value+1);
  }catch(cause){setError(cause instanceof ApiRequestError&&cause.status===409?`${cause.message} Tải lại để kiểm tra phiên bản và ngân sách hiện tại.`:cause instanceof Error?cause.message:'Không thể ghi quyết định.');}finally{running.current=false;setBusy(false);}}
 return <main className="management-main purchase-order-page"><h1>Quyết định duyệt{data?` · ${data.order.code}`:''}</h1><div className="approval-actions"><Link to={large?'/management/large-purchase-approvals':'/management/purchase-approvals'}>Danh sách yêu cầu duyệt</Link>
  <button disabled={loading||busy} onClick={()=>setRetry(value=>value+1)}>Tải lại</button></div>{loading&&<p role="status">Đang tải yêu cầu…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{success&&<p role="status" className="form-success">{success}</p>}
  {data&&<><BudgetSummary budget={data.budget} orderTotal={data.order.total}/><section className="management-section"><h2>Đơn trình duyệt</h2><dl className="purchase-order-summary"><dt>Nhà cung cấp</dt><dd>{data.order.supplier}</dd><dt>Phiên bản hiện tại / trình</dt><dd>{data.order.version} / {data.requestedVersion}</dd><dt>Trạng thái quyết định</dt><dd>{data.status==='SUBMITTED'?'Chờ duyệt':data.status==='APPROVED'?'Đã duyệt':'Đã từ chối'}</dd></dl>
   <div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Sản phẩm</th><th>Số lượng</th><th>Giá nhập</th></tr></thead><tbody>{data.order.lines.map(line=><tr key={line.productId}><td data-label="Sản phẩm">{line.sku}<br/>{line.name}</td><td data-label="Số lượng">{line.quantity}</td><td data-label="Giá nhập">{purchaseMoney(line.unitCost)}</td></tr>)}</tbody></table></div>
   {data.selfRequested&&<p role="alert" className="form-error">Bạn là người lập hoặc người trình. Cần người duyệt độc lập.</p>}{data.expired&&<p role="alert">Yêu cầu đã hết hạn.</p>}{stale&&<p role="alert">Phiên bản đơn đã thay đổi; cần rà soát lại yêu cầu.</p>}
   {pending&&<form className="management-form" onSubmit={submit}><label htmlFor="approval-decision">Quyết định</label><select id="approval-decision" required disabled={busy} value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Chọn quyết định</option><option value="APPROVED">Phê duyệt</option><option value="REJECTED">Từ chối</option></select>
    <label htmlFor="approval-reason">Lý do quyết định</label><textarea id="approval-reason" required minLength={5} maxLength={1000} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/>
    {decision==='APPROVED'&&budgetBlocked&&data.budget.state==='CONFIGURED'&&<p role="alert" className="form-error">Đơn vượt ngân sách còn lại. Không thể phê duyệt.</p>}
    <button className="primary-button" disabled={busy||Boolean(blocked)||!decision||reason.trim().length<5}>{busy?'Đang ghi…':'Ghi quyết định'}</button>
   </form>}
   {!pending&&<p>Người quyết định: {data.approver??'Chưa có'} · {data.reason??'Chưa có lý do'}{data.decidedAt?` · ${new Date(data.decidedAt).toLocaleString('vi-VN')}`:''}</p>}
  </section></>}
 </main>;
}
