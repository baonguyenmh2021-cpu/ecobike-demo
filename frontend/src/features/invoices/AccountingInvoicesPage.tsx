import { useEffect,useState,type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { listInvoices,type InvoiceList } from './invoices.api';
import { formatVnd } from '../payments/payments.api';

export default function AccountingInvoicesPage() {
  const [page,setPage]=useState(1),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[type,setType]=useState('');
  const [data,setData]=useState<InvoiceList|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;setLoading(true);setData(null);setError('');
    listInvoices(page,search,type).then(value=>{if(active)setData(value)}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'Không thể tải chứng từ.');}).finally(()=>{if(active)setLoading(false)});
    return ()=>{active=false};
  },[page,search,type]);
  function submit(event:FormEvent){event.preventDefault();setPage(1);setSearch(query.trim());}
  return <main className="management-main"><h1>Quản lý hóa đơn</h1>
    <p>Tra cứu chứng từ nội bộ đã phát hành và đối chiếu VAT, giảm giá theo dữ liệu đã chốt.</p>
    <section className="management-section"><form className="management-search" onSubmit={submit}>
      <label htmlFor="invoice-search">Mã chứng từ hoặc đơn hàng</label><div><input id="invoice-search" maxLength={80} value={query} onChange={e=>setQuery(e.target.value)}/><button type="submit">Tìm kiếm</button></div>
    </form><label>Loại chứng từ <select value={type} onChange={e=>{setPage(1);setType(e.target.value)}}><option value="">Tất cả</option><option value="ORIGINAL">Gốc</option><option value="ADJUSTMENT">Điều chỉnh</option><option value="REPLACEMENT">Thay thế</option></select></label></section>
    {loading&&<p role="status">Đang tải chứng từ…</p>}{error&&<p role="alert" className="form-error">{error}</p>}
    {data&&<section className="management-section"><h2>{data.total} chứng từ</h2>
      {!data.invoices.length?<p className="management-empty">Chưa có chứng từ phù hợp.</p>:<div className="management-table-scroll"><table className="management-table feedback-table">
        <thead><tr><th>Chứng từ</th><th>Đơn hàng</th><th>Loại</th><th>Tổng</th><th>VAT</th><th>Giảm giá</th><th>Phát hành</th></tr></thead>
        <tbody>{data.invoices.map(row=><tr key={row.id}><td data-label="Chứng từ"><Link to={`/management/accounting/invoices/${row.id}`}>{row.code}</Link></td>
          <td data-label="Đơn hàng">{row.orderCode}</td><td data-label="Loại">{row.invoiceType==='ORIGINAL'?'Gốc':row.invoiceType==='ADJUSTMENT'?'Điều chỉnh':'Thay thế'}
            {row.parentInvoiceId&&<> · <Link to={`/management/accounting/invoices/${row.parentInvoiceId}`}>Gốc #{row.parentInvoiceId}</Link></>}</td>
          <td data-label="Tổng">{formatVnd(row.totalAmount)}</td><td data-label="VAT">{formatVnd(row.vatAmount??'0')}</td><td data-label="Giảm giá">{formatVnd(row.discountAmount??'0')}</td>
          <td data-label="Phát hành">{row.issuedAt?new Date(row.issuedAt).toLocaleString('vi-VN'):'Chưa có ngày'}</td></tr>)}</tbody></table></div>}
      {data.total>20&&<nav className="management-pagination" aria-label="Phân trang chứng từ"><button disabled={page<=1} onClick={()=>setPage(page-1)}>Trang trước</button><span>Trang {page} / {Math.ceil(data.total/20)}</span><button disabled={page*20>=data.total} onClick={()=>setPage(page+1)}>Trang sau</button></nav>}
    </section>}
  </main>;
}
