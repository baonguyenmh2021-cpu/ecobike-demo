import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {getSession} from '../auth/auth.api';
import {purchaseMoney} from '../procurement/procurement.api';
import {confirmReceiptDebt,getReceiptDebt,receiptDebtWarnings,type ReceiptDebtContext} from './receipt-debt.api';
import './debt-source.css';
export default function ReceiptDebtPage(){
  const [params,setParams]=useSearchParams(),id=params.get('receiptId')??'';
  const [search,setSearch]=useState(id),[data,setData]=useState<ReceiptDebtContext|null>(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[error,setError]=useState(''),[created,setCreated]=useState('');
  const [reference,setReference]=useState(''),[evidence,setEvidence]=useState(''),[due,setDue]=useState(''),[reason,setReason]=useState('');
  const running=useRef(false),operation=useRef<{fingerprint:string;key:string}|null>(null);
  useEffect(()=>{let active=true;setData(null);setError('');setLoading(false);setSearch(id);if(!id)return()=>{active=false};
    if(!/^[1-9]\d{0,18}$/.test(id)||BigInt(id)>9223372036854775807n){setError('ID phiếu nhận không hợp lệ.');return()=>{active=false};}
    setLoading(true);getReceiptDebt(id).then(value=>{if(active){setData(value);const date=value.debt?.dueAt?new Date(value.debt.dueAt):null;setDue(date?new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16):'')}}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không tải được chứng từ.')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false};
  },[id,revision]);
  function searchReceipt(event:FormEvent){event.preventDefault();setCreated('');setReference('');setEvidence('');setReason('');setParams({receiptId:search.trim()});setRevision(v=>v+1)}
  async function confirm(event:FormEvent){event.preventDefault();if(!data||data.blockers.length||running.current)return;running.current=true;setBusy(true);setError('');setCreated('');try{
    const input={expectedSnapshot:data.snapshot,expectedDebtTotal:data.debt?.total??null,reference:reference.trim(),evidenceUrl:evidence.trim(),dueAt:due?new Date(due).toISOString():null,reason:reason.trim()},fingerprint=JSON.stringify({id,...input});
    if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
    const session=await getSession(),result=await confirmReceiptDebt(id,input,session.csrfToken,operation.current.key);setCreated(result.debtId);setRevision(v=>v+1);
  }catch(cause){setError(`${cause instanceof Error?cause.message:'Không thể ghi nợ.'} Nếu QC hoặc công nợ vừa thay đổi, tải lại và đối chiếu chứng từ trước khi xác nhận.`);}finally{running.current=false;setBusy(false);}}
  return <main className="management-main receipt-debt-page"><h1>Đối chiếu nợ nhập hàng</h1><p>Kế toán xác nhận nghĩa vụ theo hàng QC đạt. Hàng bị loại/chờ QC chưa ghi nợ. Xác nhận công nợ không thực hiện chi tiền.</p>
    <form className="management-form" onSubmit={searchReceipt}><label htmlFor="receipt-debt-id">ID phiếu nhận</label><input id="receipt-debt-id" required inputMode="numeric" pattern="[1-9][0-9]*" maxLength={19} disabled={busy} value={search} onChange={e=>setSearch(e.target.value)}/><button className="primary-button" disabled={busy||loading}>Đối chiếu phiếu nhận</button></form>
    {loading&&<p role="status">Đang đối chiếu nguồn công nợ…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{created&&<p role="status" className="form-success">Đã xác nhận công nợ, chưa chi tiền. <Link to={`/management/debts/${created}`}>Xem khoản nợ</Link></p>}
    {data&&<><section className="management-section"><div className="debt-source-actions"><h2>{data.source.code} · {data.source.purchaseOrderCode??'Chưa có PO'}</h2><button disabled={busy||loading} onClick={()=>setRevision(v=>v+1)}>Tải lại đối chiếu</button></div><p>{data.source.supplier??'Chưa xác định nhà cung cấp'}</p>
      <dl className="debt-source-summary"><dt>Giá trị QC đạt</dt><dd>{data.acceptedValue===null?'Chưa xác định':purchaseMoney(data.acceptedValue)}</dd><dt>Nghĩa vụ đã ghi</dt><dd>{data.debt?purchaseMoney(data.debt.total):'Chưa có khoản nợ'}</dd><dt>Đã thanh toán</dt><dd>{data.debt?purchaseMoney(data.debt.paid):'Chưa có khoản nợ'}</dd></dl>
      {data.debt&&<p><Link to={`/management/debts/${data.debt.id}`}>Chi tiết khoản nợ hiện tại</Link></p>}
      <div className="management-table-scroll"><table className="management-table feedback-table"><thead><tr><th>Sản phẩm</th><th>Thực nhận</th><th>Đạt</th><th>Bị loại</th><th>Chờ QC</th><th>Giá trị đạt</th></tr></thead><tbody>{data.lines.map(l=><tr key={l.id}><td data-label="Sản phẩm">{l.sku}<small>{l.name}</small></td><td data-label="Thực nhận">{l.received}</td><td data-label="Đạt">{l.accepted}</td><td data-label="Bị loại">{l.rejected}</td><td data-label="Chờ QC">{l.pending}</td><td data-label="Giá trị đạt">{l.acceptedValue===null?'Thiếu giá':purchaseMoney(l.acceptedValue)}</td></tr>)}</tbody></table></div>
      {data.blockers.length>0&&<ul className="debt-source-warnings" aria-label="Kết quả đối chiếu">{data.blockers.map(code=><li key={code}>{receiptDebtWarnings[code]??code}</li>)}</ul>}
      {data.proof&&<div className="debt-source-proof"><h3>Xác nhận gần nhất</h3><p>{data.proof.reference} · {new Date(data.proof.confirmedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</p><p><a href={data.proof.evidenceUrl} target="_blank" rel="noreferrer">Bằng chứng chứng từ</a></p><p>{data.proof.reason}</p></div>}
    </section>
    {!data.blockers.length&&<section className="management-section"><h2>{data.debt?'Xác nhận phần QC đạt bổ sung':'Xác nhận khoản phải trả'}</h2><p>Đối chiếu chứng từ thực tế trước khi ghi. URL do kế toán cung cấp; hệ thống lưu bằng chứng và không tự xác minh nội dung tại URL.</p><form className="management-form" onSubmit={confirm}>
      <label htmlFor="receipt-debt-reference">Mã chứng từ nhà cung cấp</label><input id="receipt-debt-reference" required minLength={5} maxLength={160} disabled={busy} value={reference} onChange={e=>setReference(e.target.value)}/>
      <label htmlFor="receipt-debt-proof">URL bằng chứng (HTTPS)</label><input id="receipt-debt-proof" type="url" required maxLength={1000} disabled={busy} value={evidence} onChange={e=>setEvidence(e.target.value)}/>
      <label htmlFor="receipt-debt-due">Hạn thanh toán (để trống nếu chưa có)</label><input id="receipt-debt-due" type="datetime-local" disabled={busy} value={due} onChange={e=>setDue(e.target.value)}/>
      <label htmlFor="receipt-debt-reason">Nội dung đối chiếu</label><textarea id="receipt-debt-reason" required minLength={5} maxLength={1000} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/>
      <button className="primary-button" disabled={busy}>{busy?'Đang ghi nợ…':'Xác nhận ghi nợ theo QC đạt'}</button>
    </form></section>}</>}
  </main>;
}
