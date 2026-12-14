import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Link} from 'react-router-dom';
import StoreHeader from '../products/StoreHeader';
import {money} from '../products/products.api';
import {getSession} from '../auth/auth.api';
import {useOptionalSession} from '../auth/session-context';
import {requestJson,ApiRequestError} from '../../services/http-client';
import './cart.css';
type Item={sku:string;name:string;guestQuantity:number;accountQuantity:number;unitPrice:string;available:number;canTransfer:boolean};
type Preview={accountUserId:string;available:boolean;snapshot:string|null;items:Item[]};
type Intent={body:{expectedSnapshot:string;lines:{sku:string;quantity:number}[]};key:string;actor:string};
export default function GuestCartTransferPage(){
 const auth=useOptionalSession();return <GuestCartTransfer key={auth?.session?.user.id??'anonymous'}/>;
}
function GuestCartTransfer(){
 const [data,setData]=useState<Preview|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[error,setError]=useState(''),[success,setSuccess]=useState(''),[needsReview,setNeedsReview]=useState(false),[needsLogin,setNeedsLogin]=useState(false);
 const [selected,setSelected]=useState<Record<string,boolean>>({}),[quantities,setQuantities]=useState<Record<string,number>>({}),[pending,setPending]=useState<Intent|null>(null);
 const mounted=useRef(true),running=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{let live=true;setLoading(true);setError('');requestJson<Preview>('/carts/guest-transfer').then(source=>{if(live){setData(source);setSelected({});setQuantities(Object.fromEntries(source.items.map(i=>[i.sku,i.accountQuantity||i.guestQuantity])));setNeedsReview(false);setNeedsLogin(false);}}).catch(cause=>{if(live){setData(null);setNeedsLogin(cause instanceof ApiRequestError&&cause.status===401);setError(cause instanceof Error?cause.message:'Không thể xem hai giỏ hàng.');}}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[revision]);
 async function send(intent:Intent){
  if(running.current)return;running.current=true;setBusy(true);setError('');setSuccess('');
  try{const session=await getSession();if(!mounted.current)return;if(session.user.id!==intent.actor){setPending(null);setData(null);setQuantities({});setNeedsReview(true);setSelected({});setError('Tài khoản đã đổi. Tải lại và xem đúng giỏ trước khi chuyển.');return;}
   await requestJson('/carts/guest-transfer',{method:'POST',headers:{'X-CSRF-Token':session.csrfToken,'Idempotency-Key':intent.key},body:JSON.stringify(intent.body)});if(!mounted.current)return;setPending(null);setSelected({});setSuccess('Đã chuyển các dòng đã chọn. Các dòng khác trong giỏ khách được giữ nguyên.');setRevision(v=>v+1);
  }catch(cause){if(!mounted.current)return;const uncertain=!(cause instanceof ApiRequestError)||cause.status>=500;if(uncertain){setPending(intent);setError('Chưa xác định kết quả. Xem lại hai giỏ hoặc thử lại đúng thao tác đã gửi.');}else{setPending(null);const denied=cause.status===401||cause.status===403;if(denied){setData(null);setSelected({});setQuantities({});}setNeedsReview(cause.status===409||denied);setNeedsLogin(cause.status===401);setError(cause.status===409?'Giỏ, giá hoặc tồn đã thay đổi. Tải lại, xem lại và chọn các dòng cần chuyển.':cause.message);}}
  finally{running.current=false;if(mounted.current)setBusy(false);}
 }
 function transfer(e:FormEvent){e.preventDefault();if(!data?.snapshot||loading||running.current||pending||needsReview)return;const lines=data.items.filter(i=>selected[i.sku]===true).map(i=>({sku:i.sku,quantity:quantities[i.sku]}));if(!lines.length||lines.some(l=>!Number.isInteger(l.quantity)||l.quantity<1||l.quantity>100))return;void send({body:{expectedSnapshot:data.snapshot,lines},key:crypto.randomUUID(),actor:data.accountUserId});}
 const locked=busy||loading||Boolean(pending)||needsReview;
 return <><StoreHeader/><main className="store-main cart-main guest-cart-transfer"><Link to="/cart">← Xem giỏ tài khoản</Link><header className="cart-heading"><p className="eyebrow">GIỎ HÀNG</p><h1>Chuyển giỏ khách sang tài khoản</h1><p>Chỉ chuyển dòng bạn chọn. Số lượng nhập là số lượng cuối cùng trong giỏ tài khoản, không tự cộng. Dòng đã chuyển được bỏ khỏi giỏ khách; các dòng chưa chọn vẫn được giữ.</p><p>Giỏ chưa giữ hàng. Giá và tồn sẽ được kiểm tra lại khi đặt hàng.</p></header>
  <button disabled={busy||loading} onClick={()=>setRevision(v=>v+1)}>Tải lại hai giỏ</button>
  {loading&&<p role="status">Đang đối chiếu hai giỏ…</p>}{error&&<p role="alert" className="form-error">{error}</p>}{success&&<p role="status" className="form-success">{success}</p>}
  {needsLogin&&<p><Link to="/login?redirect=%2Fcart%2Fguest-transfer">Đăng nhập để xem giỏ khách trong trình duyệt này</Link></p>}
  {pending&&<section className="cart-transfer-pending"><h2>Thao tác chưa rõ kết quả</h2><p>Yêu cầu trước được giữ nguyên. Chưa thể gửi lựa chọn mới trước khi đối chiếu.</p><ul>{pending.body.lines.map(l=><li key={l.sku}>{l.sku} · Số lượng cuối cùng: {l.quantity}</li>)}</ul><button disabled={busy||loading} onClick={()=>void send(pending)}>Thử lại đúng thao tác</button></section>}
  {data&&!loading&&(!data.available?<p>Không có dòng giỏ khách còn hiệu lực để chuyển trong trình duyệt này. <Link to="/cart">Xem giỏ tài khoản hiện tại</Link></p>:<form onSubmit={transfer} className="cart-transfer-form"><fieldset disabled={locked}><legend>Chọn dòng và số lượng muốn giữ</legend>{data.items.map((i,index)=><section className="cart-transfer-row" key={i.sku}><h2>{i.name}</h2><p>Mã: {i.sku} · Giá hiện tại: {money(i.unitPrice)}</p><p>Giỏ khách: {i.guestQuantity} · Giỏ tài khoản: {i.accountQuantity}</p><label className="cart-transfer-choice"><input type="checkbox" disabled={!i.canTransfer} checked={selected[i.sku]===true} onChange={e=>setSelected(s=>({...s,[i.sku]:e.target.checked}))}/>Chuyển {i.sku}</label>{!i.canTransfer&&<p>Sản phẩm hiện chưa thể chuyển; dòng này được giữ trong giỏ khách.</p>}<label htmlFor={`transfer-quantity-${index}`}>Số lượng cuối cùng cho {i.sku}</label><input id={`transfer-quantity-${index}`} type="number" inputMode="numeric" required={selected[i.sku]===true} min={1} max={Math.min(100,i.available)} disabled={selected[i.sku]!==true||!i.canTransfer} value={quantities[i.sku]??i.guestQuantity} onChange={e=>setQuantities(q=>({...q,[i.sku]:Number(e.target.value)}))}/></section>)}<button className="primary-button" disabled={!data.items.some(i=>selected[i.sku]===true)}>{busy?'Đang chuyển…':'Chuyển các dòng đã chọn'}</button></fieldset></form>)}
 </main></>;
}
