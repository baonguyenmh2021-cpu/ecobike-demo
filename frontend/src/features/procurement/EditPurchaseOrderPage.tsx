import {useEffect,useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {purchaseDetail,type PurchaseDetail} from './procurement.api';
import {PurchaseOrderForm} from './NewPurchaseOrderPage';
import {useOptionalSession} from '../auth/session-context';

export default function EditPurchaseOrderPage(){
  const {id=''}=useParams();return <EditPurchaseOrder key={id} id={id}/>;
}
function EditPurchaseOrder({id}:{id:string}){
  const handleAuthError=useOptionalSession()?.handleAuthError;
  const [data,setData]=useState<PurchaseDetail|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[revision,setRevision]=useState(0),[read,setRead]=useState(0);
  useEffect(()=>{let active=true;setLoading(true);setError('');
    purchaseDetail(id).then(value=>{if(active){setData(value);setRead(n=>n+1);}}).catch(cause=>{if(active&&!handleAuthError?.(cause))setError(cause instanceof Error?cause.message:'Không thể tải đơn nhập.');}).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false};
  },[id,revision,handleAuthError]);
  if(!data)return <main className="management-main"><h1>Sửa đơn nhập</h1>{loading&&<p role="status">Đang tải đơn nhập…</p>}{error&&<p role="alert">{error}</p>}<button disabled={loading} onClick={()=>setRevision(n=>n+1)}>Thử tải lại</button></main>;
  if(data.status!=='DRAFT')return <main className="management-main"><h1>Đơn không còn là bản nháp</h1><p>Tải lại chi tiết để kiểm tra trạng thái hiện tại. Không thể sửa đơn đã trình duyệt hoặc đã hủy.</p><Link to={`/management/purchase-orders/${id}`}>Về chi tiết đơn nhập</Link></main>;
  return <>{loading&&<p role="status">Đang tải lại đơn…</p>}{error&&<p role="alert">{error}</p>}<PurchaseOrderForm key={`${id}:${data.version}`} initial={data} readRevision={read} reading={loading} onReload={()=>setRevision(n=>n+1)}/></>;
}
