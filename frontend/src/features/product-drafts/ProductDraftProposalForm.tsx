import NewWarrantyPolicyFields from './NewWarrantyPolicyFields';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {getSession} from '../auth/auth.api';
import {draftPolicies,submitDraft,type ProductDraft,type ActivationProposal,type NewWarrantyPolicy,type WarrantyOption} from './product-drafts.api';

export default function ProductDraftProposalForm({draft,onSaved}:{draft:ProductDraft;onSaved:()=>void}){
 const [policies,setPolicies]=useState<WarrantyOption[]|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[busy,setBusy]=useState(false);
 const [price,setPrice]=useState(''),[effective,setEffective]=useState(''),[policy,setPolicy]=useState(''),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [newPolicy,setNewPolicy]=useState(false),[proposedPolicy,setProposedPolicy]=useState<NewWarrantyPolicy>({versionCode:'',vehicleMonths:12,batteryMonths:null,motorMonths:null,terms:'',maintenanceSchedule:null});
 const running=useRef(false),operation=useRef<{fingerprint:string;key:string}|null>(null);
 useEffect(()=>{let active=true;setPolicies(null);setError('');draftPolicies().then(v=>{if(active)setPolicies(v.policies)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Không tải được chính sách.')});return()=>{active=false};},[retry]);
 async function submit(event:FormEvent){event.preventDefault();if(running.current)return;running.current=true;setBusy(true);setError('');try{
  const input:ActivationProposal={expectedVersion:draft.version,proposedPrice:price,effectiveAt:new Date(effective).toISOString(),...(newPolicy?{newWarrantyPolicy:proposedPolicy}:{warrantyPolicyVersion:policy}),imagesMatchSku:confirmed,reason:reason.trim()},fingerprint=JSON.stringify({id:draft.id,...input});
  if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};const session=await getSession();await submitDraft(draft.id,input,session.csrfToken,operation.current.key);onSaved();
 }catch(e){setError(`${e instanceof Error?e.message:'Không trình được gói kích hoạt.'} Kiểm tra phiên bản, dữ liệu kỹ thuật, ảnh chính và chính sách; tải lại hồ sơ nếu đã có thay đổi.`);}finally{running.current=false;setBusy(false);}}
 const chosen=policies?.find(p=>p.versionCode===policy);
 return <><p>Cần đủ thông số theo loại xe, mô tả, màu và ảnh chính. Giá và bảo hành dưới đây chỉ là đề xuất. Kho xác nhận ảnh đúng SKU; hệ thống chưa xác minh nội dung ảnh. Chọn phiên bản đã duyệt hoặc đề xuất phiên bản mới để Chủ cửa hàng quyết định cùng gói.</p>
 {!policies&&!error&&<p role="status">Đang tải chính sách bảo hành…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{!policies&&error&&<button onClick={()=>setRetry(v=>v+1)}>Tải lại chính sách</button>}
 {policies&&<form className="management-form" onSubmit={submit}>
 <label htmlFor="proposal-price">Giá bán đề xuất (VND)</label><input id="proposal-price" required inputMode="decimal" pattern="[1-9][0-9]{0,15}([.][0-9]{1,2})?" disabled={busy} value={price} onChange={e=>setPrice(e.target.value)}/>
 <label htmlFor="proposal-effective">Hiệu lực đề xuất (giờ địa phương)</label><input id="proposal-effective" type="datetime-local" step="1" required disabled={busy} value={effective} onChange={e=>setEffective(e.target.value)}/>
 <label htmlFor="proposal-policy-mode">Nguồn chính sách bảo hành</label><select id="proposal-policy-mode" disabled={busy} value={newPolicy?'NEW':'EXISTING'} onChange={e=>setNewPolicy(e.target.value==='NEW')}><option value="EXISTING">Chọn phiên bản đã duyệt</option><option value="NEW">Đề xuất phiên bản mới</option></select>
 {newPolicy?<NewWarrantyPolicyFields value={proposedPolicy} onChange={setProposedPolicy} disabled={busy}/>:<><label htmlFor="proposal-policy">Phiên bản bảo hành đề xuất</label><select id="proposal-policy" required disabled={busy} value={policy} onChange={e=>setPolicy(e.target.value)}><option value="">Chọn chính sách đã duyệt</option>{policies.map(p=><option key={p.versionCode} value={p.versionCode}>{p.versionCode}</option>)}</select></>}
 {!newPolicy&&chosen&&<p>Xe/sản phẩm: {chosen.vehicleMonths} tháng · Pin: {chosen.batteryMonths??'không quy định'} · Động cơ: {chosen.motorMonths??'không quy định'} · Điều khoản: {typeof chosen.terms==='string'?chosen.terms:JSON.stringify(chosen.terms)}</p>}
 <label htmlFor="proposal-reason">Lý do đề xuất</label><input id="proposal-reason" required minLength={5} maxLength={1000} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/>
 <label htmlFor="proposal-images">Tôi đã kiểm tra các ảnh tham chiếu đúng SKU này</label><input id="proposal-images" type="checkbox" required disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
 <button className="primary-button" disabled={busy}>{busy?'Đang trình…':'Trình Chủ cửa hàng qua UC55'}</button></form>}</>;
}
