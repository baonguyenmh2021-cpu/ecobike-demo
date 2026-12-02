import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatVnd } from '../payments/payments.api';
import { getInvoice, type Invoice } from './invoices.api';

export default function InvoiceDetailPage({accounting=false}:{accounting?:boolean}) {
  const { id = '' } = useParams();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);setInvoice(null);setError('');
    getInvoice(id,accounting).then((value) => { if (active) { setInvoice(value); setError(''); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message :
        'Không thể tải chứng từ.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id,accounting]);
  return <main className="management-main">
    <Link className="management-back-link" to={accounting?'/management/accounting/invoices':'/management/invoices/new'}>← Chứng từ</Link>
    <div className="management-title-row"><div><p className="eyebrow">Bán hàng / Chứng từ</p>
      <h1>{invoice?.code ?? 'Chi tiết chứng từ'}</h1></div>
      {invoice && <button className="primary-button invoice-print-button" type="button"
        onClick={() => window.print()}>In chứng từ</button>}</div>
    {loading && <p role="status">Đang tải chứng từ…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {invoice && <><section className="management-section"><h2>Thông tin phát hành</h2>
      <p>Loại: {invoice.invoiceType === 'ORIGINAL' ? 'Gốc' : invoice.invoiceType === 'REPLACEMENT'?'Thay thế':'Điều chỉnh'} · Trạng thái: {invoice.status}</p>
      <p>Đơn: {invoice.snapshot.order?.code ?? invoice.snapshot.orderCode} · Phát hành: {invoice.issuedAt?new Date(invoice.issuedAt).toLocaleString('vi-VN'):'Chưa có ngày'}</p>
      <p>Tổng chứng từ: <strong>{formatVnd(invoice.totalAmount)}</strong> · Thuế: {formatVnd(invoice.vatAmount ?? '0')} · Giảm giá: {formatVnd(invoice.discountAmount??'0')}</p>
      {invoice.parentInvoiceId && <p>Chứng từ gốc: <Link to={`/management/${accounting?'accounting/':''}invoices/${invoice.parentInvoiceId}`}>#{invoice.parentInvoiceId}</Link></p>}
      {invoice.snapshot.returnRequestId && <p>Đổi trả: #{invoice.snapshot.returnRequestId}</p>}
      <p>Chứng từ nội bộ EcoBike; không thay thế hóa đơn điện tử pháp lý.</p>
    </section>
      {invoice.snapshot.items && <section className="management-section"><h2>Dòng hàng tại thời điểm phát hành</h2>
        <div className="management-table-scroll"><table className="management-table feedback-table">
          <thead><tr><th>SKU</th><th>Sản phẩm</th><th>Số lượng</th><th>Đơn giá</th></tr></thead>
          <tbody>{invoice.snapshot.items.map((item) => <tr key={item.id}>
            <td data-label="SKU">{item.sku_snapshot}</td>
            <td data-label="Sản phẩm">{item.name_snapshot}</td>
            <td data-label="Số lượng">{item.quantity}</td>
            <td data-label="Đơn giá">{formatVnd(item.unit_price)}</td>
          </tr>)}</tbody></table></div></section>}
    </>}
  </main>;
}
