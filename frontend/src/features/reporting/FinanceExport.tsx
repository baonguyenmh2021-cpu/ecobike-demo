import {useEffect,useRef,useState} from 'react';
import {useOutletContext} from 'react-router-dom';
import type {AuthSession} from '../auth/auth.api';
export default function FinanceExport({from,to,channel}:{from:string;to:string;channel:string}){
 const session=useOutletContext<AuthSession|undefined>(),allowed=session?.sessionScope==='FULL'&&session.permissions.includes('UC44')&&session.permissions.includes('UC45');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const active=useRef(true),controller=useRef<AbortController|null>(null);
 useEffect(()=>{active.current=true;return()=>{active.current=false;controller.current?.abort();};},[]);
 async function download(format:'xlsx'|'pdf'){
  if(busy)return;setBusy(true);setMessage('');const abort=new AbortController();controller.current=abort;
  try{
   const q=new URLSearchParams({format,from,to,channel}),origin=(import.meta.env.VITE_API_BASE_URL??'').replace(/\/$/,'');
   const response=await fetch(`${origin}/api/reports/export?${q}`,{credentials:'include',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(60000)])});
   if(!response.ok){const e=await response.json().catch(()=>null);throw new Error(e?.message??`Không thể xuất báo cáo (${response.status}).`);}
   const expected=format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
   if(!response.headers.get('content-type')?.includes(expected))throw new Error('Định dạng file trả về không hợp lệ.');
   const blob=await response.blob();if(!active.current)return;
   const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`ecobike-finance-${from}-${to}-${channel}.${format}`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setMessage(`Đã tải ${format.toUpperCase()}. Snapshot và trạng thái dữ liệu nằm trong file.`);
  }catch(e){if(active.current)setMessage(e instanceof Error?e.message:'Không thể xuất báo cáo.');}finally{if(active.current)setBusy(false);}
 }
 if(!allowed)return null;
 return <section className="management-section" aria-label="Xuất báo cáo"><h2>Xuất báo cáo</h2><p>Xuất toàn bộ dòng theo kỳ/kênh đã áp dụng, không theo trang. File đọc snapshot mới tại lúc tải; thời điểm chốt được ghi trong file. Chi phí và lợi nhuận hoạt động vẫn chưa xác định.</p>
  <div className="report-export-actions"><button type="button" className="primary-button" disabled={busy} onClick={()=>download('xlsx')}>Tải Excel</button><button type="button" className="primary-button" disabled={busy} onClick={()=>download('pdf')}>Tải PDF</button></div>
  <p role="status" aria-live="polite">{busy?'Đang tạo file…':message}</p>
 </section>;
}
