import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {purchaseMoney} from '../procurement/procurement.api';
import {getDebtSource,receiptDebtWarnings,type DebtSource} from './receipt-debt.api';
import './debt-source.css';
export default function DebtSourcePanel({id}:{id:string}){
 const [data,setData]=useState<DebtSource|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setData(null);setError('');setLoading(true);getDebtSource(id).then(v=>{if(active)setData(v)}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không đối chiếu được chứng từ.')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false};},[id,revision]);
 return <section className="management-section"><div className="debt-source-actions"><h2>Đối chiếu chứng từ nguồn</h2><button disabled={loading} onClick={()=>setRevision(v=>v+1)}>Đối chiếu lại nguồn</button></div>
  {loading&&<p role="status">Đang kiểm tra nguồn công nợ…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
  {data&&<>{data.state==='UNSUPPORTED'?<p>Đối chiếu chi tiết tại đây hiện hỗ trợ nợ nhà cung cấp theo PO và phiếu nhận.</p>:data.source?<>
    <p>{data.source.purchaseOrderCode} · {data.source.purchaseOrderStatus} · Đã khớp đối tác. Kết quả này không thay thế xác nhận nghĩa vụ hay chứng từ chi.</p>
    <dl className="debt-source-summary"><dt>Tổng PO</dt><dd>{purchaseMoney(data.source.orderTotal)}</dd><dt>Thực nhận</dt><dd>{data.source.qc.received}</dd><dt>QC đạt / bị loại / chờ</dt><dd>{data.source.qc.accepted} / {data.source.qc.rejected} / {data.source.qc.pending}</dd><dt>Giá trị QC đạt để đối chiếu</dt><dd>{data.source.qc.acceptedValue===null?'Thiếu giá thực nhập':purchaseMoney(data.source.qc.acceptedValue)}</dd></dl>
    {data.source.receipt&&<p><Link to={`/management/receipt-debts?receiptId=${data.source.receipt.id}`}>Đối chiếu nghĩa vụ theo {data.source.receipt.code}</Link></p>}
  </>:<p className="form-error" role="alert">Chứng từ nguồn thiếu hoặc không khớp đối tác. Không thể dùng kết quả này để xác nhận nghĩa vụ.</p>}
  {data.warnings.length>0&&<ul className="debt-source-warnings" aria-label="Cảnh báo chứng từ nguồn">{data.warnings.map(code=><li key={code}>{receiptDebtWarnings[code]??code}</li>)}</ul>}</>}
 </section>;
}
