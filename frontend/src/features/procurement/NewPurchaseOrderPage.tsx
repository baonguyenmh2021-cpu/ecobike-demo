import {useEffect,useRef,useState} from 'react';
import {Link,useNavigate,useSearchParams} from 'react-router-dom';
import {getSession} from '../auth/auth.api';
import {createPurchase,editDraftPurchase,purchaseMoney,purchaseOptions,type PurchaseOptions,type PurchaseDetail} from './procurement.api';
import {ApiRequestError} from '../../services/http-client';
import {useOptionalSession} from '../auth/session-context';
import './procurement.css';
interface DraftLine {productId:string;sku:string;name:string;quantity:string;unitCost:string;}
export default function NewPurchaseOrderPage(){
  return <PurchaseOrderForm/>;
}
export function PurchaseOrderForm({initial,readRevision=0,onReload,reading=false}:{initial?:PurchaseDetail;readRevision?:number;onReload?:()=>void;reading?:boolean}){
  const navigate=useNavigate(),[params]=useSearchParams();
  const handleAuthError=useOptionalSession()?.handleAuthError;
  const [productQuery,setProductQuery]=useState((params.get('sku')??'').slice(0,100)),[supplierQuery,setSupplierQuery]=useState('');
  const [search,setSearch]=useState({productQuery,supplierQuery}),[options,setOptions]=useState<PurchaseOptions|null>(null);
  const [supplierId,setSupplierId]=useState(initial?.supplierId??''),[productId,setProductId]=useState(''),[lines,setLines]=useState<DraftLine[]>(()=>initial?.lines.map(line=>({...line,quantity:String(line.quantity)}))??[]);
  const [reason,setReason]=useState(''),[needsReview,setNeedsReview]=useState(false);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const running=useRef(false),operation=useRef<{fingerprint:string;key:string}|null>(null);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false};},[]);
  useEffect(()=>{setNeedsReview(false);setError('');},[readRevision]);
  useEffect(()=>{let active=true;setLoading(true);setError('');setOptions(null);
    purchaseOptions(search.productQuery,search.supplierQuery).then(value=>{if(active)setOptions(value)}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không thể tải danh mục.');}).finally(()=>{if(active)setLoading(false)});
    return()=>{active=false};
  },[search]);
  const valid=lines.length>0&&lines.every(line=>/^[1-9]\d*$/.test(line.quantity)&&Number(line.quantity)<=2147483647&&/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(line.unitCost));
  const total=valid?lines.reduce((sum,line)=>{const [whole,fraction='']=line.unitCost.split('.');return sum+(BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0')))*BigInt(line.quantity);},0n):null;
  async function save(event:React.FormEvent){event.preventDefault();if(running.current||reading||!valid||needsReview||!supplierId||initial&&Array.from(reason.trim()).length<5)return;
    running.current=true;setBusy(true);setError('');
    try{const input={supplierId,lines:lines.map(line=>({productId:line.productId,quantity:Number(line.quantity),unitCost:line.unitCost}))};
      const editInput=initial?{...input,expectedVersion:initial.version,reason:reason.trim()}:null;
      const fingerprint=JSON.stringify(editInput??input);if(operation.current?.fingerprint!==fingerprint)operation.current={fingerprint,key:crypto.randomUUID()};
      const session=await getSession();if(!mounted.current)return;
      const saved=initial&&editInput?await editDraftPurchase(initial.id,editInput,session.csrfToken,operation.current.key):await createPurchase(input,session.csrfToken,operation.current.key);
      if(mounted.current)navigate(`/management/purchase-orders/${saved.id}`);
    }catch(cause){if(!mounted.current||handleAuthError?.(cause))return;
      const uncertain=initial&&(!(cause instanceof ApiRequestError)||cause.status===409||cause.status>=500);
      if(uncertain){setNeedsReview(true);setError(`${cause instanceof ApiRequestError?cause.message:'Chưa nhận được kết quả lưu.'} Tải lại đơn để kiểm tra trước khi tiếp tục. Không tự gửi lại thao tác.`);}
      else setError(cause instanceof Error?cause.message:'Không thể lưu đơn nhập.');
    }finally{running.current=false;if(mounted.current)setBusy(false);}
  }
  return <main className="management-main purchase-order-page"><h1>{initial?`Sửa đơn nhập · ${initial.code}`:'Lập đơn nhập'}</h1><p>Chọn nhà cung cấp và nhập giá đã thỏa thuận. Lưu nháp trước khi kiểm tra và trình duyệt.</p><div className="approval-actions"><Link to={initial?`/management/purchase-orders/${initial.id}`:'/management/purchase-orders'}>{initial?'Về chi tiết đơn nhập':'Danh sách đơn nhập'}</Link>
    {initial&&<button type="button" disabled={busy||reading} onClick={onReload}>Tải lại đơn</button>}</div>
    <section className="management-section"><h2>Tìm nhà cung cấp và sản phẩm</h2><form className="reconciliation-filters" onSubmit={e=>{e.preventDefault();if(!initial)setSupplierId('');setProductId('');setSearch({productQuery:productQuery.trim(),supplierQuery:supplierQuery.trim()});}}>
      <label htmlFor="po-supplier-search">Tên nhà cung cấp</label><input id="po-supplier-search" maxLength={100} value={supplierQuery} disabled={busy} onChange={e=>setSupplierQuery(e.target.value)}/>
      <label htmlFor="po-product-search">SKU hoặc tên sản phẩm</label><input id="po-product-search" maxLength={100} value={productQuery} disabled={busy} onChange={e=>setProductQuery(e.target.value)}/>
      <button disabled={busy||loading}>Tìm danh mục</button></form><p>Tối đa 20 kết quả mỗi danh mục; nhập từ khóa để tìm tiếp.</p>
    </section>
    {loading&&<p role="status">Đang tải danh mục…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
    {options&&<form onSubmit={save}><section className="management-section"><h2>Nội dung đơn nhập</h2>
      <div className="reconciliation-filters"><label htmlFor="po-supplier">Nhà cung cấp</label><select id="po-supplier" required disabled={busy} value={supplierId} onChange={e=>setSupplierId(e.target.value)}><option value="">Chọn nhà cung cấp</option>{initial&&!options.suppliers.some(row=>row.id===initial.supplierId)&&<option value={initial.supplierId}>{initial.supplier} (đang lưu trên đơn)</option>}{options.suppliers.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select>
        <label htmlFor="po-product">Sản phẩm</label><select id="po-product" disabled={busy} value={productId} onChange={e=>setProductId(e.target.value)}><option value="">Chọn SKU</option>{options.products.map(row=><option key={row.id} value={row.id}>{row.sku} · {row.name}</option>)}</select>
        <button type="button" disabled={busy||!productId||lines.length>=50} onClick={()=>{const product=options.products.find(row=>row.id===productId);if(!product)return;if(lines.some(line=>line.productId===product.id)){setError('SKU đã có trong đơn.');return;}setError('');setLines([...lines,{productId:product.id,sku:product.sku,name:product.name,quantity:'1',unitCost:''}]);}}>Thêm dòng hàng</button>
      </div>
      {!lines.length?<p>Chưa có dòng hàng. Chọn SKU rồi thêm vào đơn.</p>:<div className="management-table-scroll"><table className="management-table feedback-table purchase-lines"><thead><tr><th>Sản phẩm</th><th>Số lượng đặt</th><th>Đơn giá nhập (₫)</th><th>Thao tác</th></tr></thead><tbody>{lines.map((line,index)=><tr key={line.productId}>
        <td data-label="Sản phẩm">{line.sku}<br/>{line.name}</td><td data-label="Số lượng đặt"><input aria-label={`Số lượng ${line.sku}`} type="number" min="1" max="2147483647" step="1" required disabled={busy} value={line.quantity} onChange={e=>setLines(lines.map((row,i)=>i===index?{...row,quantity:e.target.value}:row))}/></td>
        <td data-label="Đơn giá nhập"><input aria-label={`Đơn giá ${line.sku}`} inputMode="decimal" placeholder="VD: 4000000.00" required pattern="(0|[1-9][0-9]{0,15})(\.[0-9]{1,2})?" disabled={busy} value={line.unitCost} onChange={e=>setLines(lines.map((row,i)=>i===index?{...row,unitCost:e.target.value}:row))}/></td>
        <td data-label="Thao tác"><button type="button" disabled={busy} onClick={()=>setLines(lines.filter((_,i)=>i!==index))}>Xóa dòng {line.sku}</button></td>
      </tr>)}</tbody></table></div>}
      <p>Tổng dự kiến: <strong>{total===null?'Nhập số lượng và giá hợp lệ':purchaseMoney(`${total/100n}.${(total%100n).toString().padStart(2,'0')}`)}</strong></p>
      <div className={initial?'management-form':undefined}>{initial&&<><label htmlFor="po-edit-reason">Lý do sửa đơn nháp</label><textarea id="po-edit-reason" required minLength={5} maxLength={1000} disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/></>}
      <button className="primary-button" disabled={busy||reading||needsReview||!valid||!supplierId||Boolean(initial&&Array.from(reason.trim()).length<5)}>{busy?'Đang lưu…':initial?'Lưu thay đổi bản nháp':'Lưu bản nháp'}</button>
      </div>
    </section></form>}
  </main>;
}
