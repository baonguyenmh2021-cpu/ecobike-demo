import { useEffect, useState, type FormEvent } from 'react';
import { useOutletContext } from 'react-router-dom';
import type { AuthSession } from '../auth/auth.api';
import { fetchCatalog, type CatalogItem } from '../products/products.api';
import { formatMoney, quotePromotion, type PromotionQuoteResponse } from './promotions.api';
import './promotions.css';

export default function PromotionQuotePage() {
  const session = useOutletContext<AuthSession>();
  const canQuote = session.sessionScope === 'FULL' && session.permissions.includes('UC23');

  const [products, setProducts] = useState<CatalogItem[]>([]);
  const [selectedSku, setSelectedSku] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [channel, setChannel] = useState<'POS' | 'ONLINE'>('POS');
  const [code, setCode] = useState('');
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PromotionQuoteResponse | null>(null);

  useEffect(() => {
    if (!canQuote) {
      setLoadingProducts(false);
      setError('Tài khoản không có quyền kiểm tra báo giá khuyến mãi (UC23).');
      return;
    }
    let active = true;
    setLoadingProducts(true);
    fetchCatalog(new URLSearchParams({ limit: '50' }))
      .then((res) => {
        if (!active) return;
        setProducts(res.items);
        if (res.items[0]) setSelectedSku(res.items[0].sku);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Không tải được sản phẩm.');
      })
      .finally(() => {
        if (active) setLoadingProducts(false);
      });
    return () => {
      active = false;
    };
  }, [canQuote]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canQuote || !selectedSku) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const quote = await quotePromotion({
        code: code.trim().toUpperCase(),
        channel,
        items: [{ sku: selectedSku, quantity }],
      });
      setResult(quote);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Mã khuyến mãi không đủ điều kiện áp dụng.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="management-main promotions-page">
      <h1>Kiểm tra mã khuyến mãi (UC23)</h1>
      <p>
        Tính báo giá giảm theo sản phẩm, kênh bán và lượt còn lại. Xem trước chỉ đọc, không trừ lượt sử dụng cho tới khi chốt đơn.
      </p>

      {loadingProducts && <p role="status">Đang tải danh sách sản phẩm…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}

      {canQuote && !loadingProducts && (
        <section className="management-section">
          <form className="management-form promotions-form" onSubmit={(e) => void submit(e)}>
            <div className="promotions-grid">
              <div className="promotions-field">
                <label htmlFor="quote-code">Mã khuyến mãi</label>
                <input
                  id="quote-code"
                  required
                  maxLength={80}
                  disabled={busy}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="VD: ECO10"
                />
              </div>

              <div className="promotions-field">
                <label htmlFor="quote-channel">Kênh bán hàng</label>
                <select
                  id="quote-channel"
                  disabled={busy}
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as 'POS' | 'ONLINE')}
                >
                  <option value="POS">Tại quầy (POS)</option>
                  <option value="ONLINE">Đơn online</option>
                </select>
              </div>

              <div className="promotions-field">
                <label htmlFor="quote-sku">Sản phẩm</label>
                <select
                  id="quote-sku"
                  disabled={busy}
                  value={selectedSku}
                  onChange={(e) => setSelectedSku(e.target.value)}
                >
                  {products.map((p) => (
                    <option key={p.sku} value={p.sku}>
                      {p.sku} — {p.name} ({formatMoney(p.list_price_exact ?? String(p.list_price))})
                    </option>
                  ))}
                </select>
              </div>

              <div className="promotions-field">
                <label htmlFor="quote-qty">Số lượng</label>
                <input
                  id="quote-qty"
                  type="number"
                  min={1}
                  max={100}
                  required
                  disabled={busy}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
            </div>

            <button type="submit" className="primary-button" disabled={busy || !selectedSku}>
              {busy ? 'Đang kiểm tra…' : 'Kiểm tra mã'}
            </button>
          </form>
        </section>
      )}

      {result && (
        <section className="management-section" aria-live="polite">
          <h2>Kết quả báo giá · {result.code}</h2>
          <p className="promotions-note">
            Xem trước hợp lệ (chỉ đọc, chưa tiêu hao lượt sử dụng). Đã dùng {result.usedCount}
            {result.maxUses !== null ? ` / ${result.maxUses}` : ''} lượt.
          </p>
          <dl className="promotions-summary">
            <div>
              <dt>Tạm tính hàng</dt>
              <dd>{formatMoney(result.subtotal)}</dd>
            </div>
            <div>
              <dt>Phần đủ điều kiện</dt>
              <dd>{formatMoney(result.eligibleSubtotal)}</dd>
            </div>
            <div>
              <dt>Số tiền giảm</dt>
              <dd>−{formatMoney(result.discountAmount)}</dd>
            </div>
            <div>
              <dt>Tiền hàng sau giảm</dt>
              <dd>{formatMoney(result.finalMerchandise)}</dd>
            </div>
          </dl>
        </section>
      )}
    </main>
  );
}
