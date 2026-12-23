import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiRequestError } from '../../services/http-client';
import { getCart, type Cart } from '../cart/cart.api';
import { money } from '../products/products.api';
import StoreHeader from '../products/StoreHeader';
import { getQuote, placeOrder, type FulfillmentMethod, type PlacedOrder,
  type Quote } from './checkout.api';
import './checkout.css';
import BankTransferInstructions from '../payments/BankTransferInstructions';
import { useOrderHold } from '../orders/OrderHoldStatus';

export default function CheckoutPage() {
  const [cart, setCart] = useState<Cart | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [method, setMethod] = useState<FulfillmentMethod>('PICKUP');
  const [paymentPreference, setPaymentPreference] = useState<
    'PAY_AT_PICKUP' | 'COD' | 'BANK_TRANSFER'>('PAY_AT_PICKUP');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [promoInput, setPromoInput] = useState('');
  const [appliedCode, setAppliedCode] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState('');
  const key = useRef<string | null>(null);
  const appliedCodeRef = useRef('');

  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setQuote(null);
    getCart().then(async (value) => {
      if (!active) return;
      setCart(value);
      if (value.items.length === 0 || !value.canCheckout) return;
      const code = appliedCodeRef.current;
      try {
        const next = await getQuote(method, code || undefined);
        if (active) setQuote(next);
      } catch (cause) {
        if (!active) return;
        if (code) {
          appliedCodeRef.current = '';
          setAppliedCode('');
          setPromoError(cause instanceof Error ? cause.message : 'Mã khuyến mãi không còn hợp lệ.');
          const fallback = await getQuote(method);
          if (active) setQuote(fallback);
        } else {
          throw cause;
        }
      }
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message :
      'Không thể lấy báo giá.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [method]);

  function changeMethod(value: FulfillmentMethod) {
    key.current = null; setMethod(value);
    setPaymentPreference(value === 'DELIVERY' ? 'COD' : 'PAY_AT_PICKUP');
    if (value === 'PICKUP') setAddress('');
  }

  async function applyPromo() {
    const trimmed = promoInput.trim().toUpperCase();
    if (!trimmed) {
      setPromoError('Vui lòng nhập mã khuyến mãi.');
      return;
    }
    setPromoBusy(true);
    setPromoError('');
    key.current = null;
    try {
      const next = await getQuote(method, trimmed);
      const nextCode = next.promotionCode ?? trimmed;
      appliedCodeRef.current = nextCode;
      setQuote(next);
      setAppliedCode(nextCode);
      setPromoInput(nextCode);
    } catch (cause) {
      setPromoError(cause instanceof Error ? cause.message : 'Mã khuyến mãi không đủ điều kiện.');
    } finally {
      setPromoBusy(false);
    }
  }

  async function clearPromo() {
    setPromoBusy(true);
    setPromoError('');
    key.current = null;
    try {
      const next = await getQuote(method);
      appliedCodeRef.current = '';
      setQuote(next);
      setAppliedCode('');
      setPromoInput('');
    } catch (cause) {
      setPromoError(cause instanceof Error ? cause.message : 'Không thể cập nhật báo giá.');
    } finally {
      setPromoBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cart || !quote) return;
    setBusy(true); setError('');
    try {
      key.current ??= crypto.randomUUID();
      const result = await placeOrder({ receiverName: name, receiverPhone: phone,
        receiverEmail: email.trim(), fulfillmentMethod: method,
        ...(method === 'DELIVERY' ? { shippingAddress: address } : {}),
        paymentPreference,
        quoteHash: quote.quoteHash,
        ...(quote.promotionCode ? { promotionCode: quote.promotionCode } : {}) }, cart.csrfToken, key.current);
      setPlaced(result); key.current = null;
    } catch (cause) {
      if (cause instanceof ApiRequestError && (cause.status === 409 || cause.status === 422)) {
        getQuote(method, appliedCode || undefined).then(setQuote).catch(() => {
          setAppliedCode('');
          getQuote(method).then(setQuote).catch(() => {});
        });
      }
      setError(cause instanceof Error ? cause.message : 'Không thể đặt hàng.');
    } finally { setBusy(false); }
  }

  const placedHold = useOrderHold(placed?.holdExpiresAt ?? null, placed ? 'PLACED' : 'NONE');
  return <div className="store-page"><StoreHeader /><main className="store-main checkout-main">
    <Link className="back-link" to="/cart">← Quay lại giỏ hàng</Link>
    <p className="eyebrow">Cửa hàng / Đặt hàng</p><h1>Xác nhận đặt hàng</h1>
    {loading && <p role="status">Đang kiểm tra giá và tồn kho…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {placed ? <section className="checkout-success" role="status"><h2>Đã đặt đơn {placed.code}</h2>
      <p>Trạng thái: đã đặt, chưa thanh toán. Hàng được giữ đến {new Date(placed.holdExpiresAt).toLocaleString('vi-VN')}.</p>
      <p>Tổng tạm tính đã chốt: <strong>{money(Number(placed.total))}</strong>{placed.promotionCode ? ` (đã giảm ${money(Number(placed.discountAmount ?? 0))} với mã ${placed.promotionCode})` : ''}.</p>
      {paymentPreference === 'BANK_TRANSFER' && <>
        <p>Đơn đang chờ đối chiếu chuyển khoản. Cửa hàng xác nhận sau khi kiểm tra tiền thực nhận.</p>
        <BankTransferInstructions key={placed.code} amountDue={placed.total} reference={`ECO ${placed.code}`}
          disabledReason={!placedHold.valid || placedHold.expired
            ? 'Đã hết thời hạn giữ hàng. Liên hệ cửa hàng trước khi chuyển tiền.' : null} />
      </>}
      <p><Link to={`/track-order?code=${encodeURIComponent(placed.code)}`}>
        Xác minh email và theo dõi đơn</Link></p></section> :
      cart && !cart.canCheckout ? <p>Giỏ có sản phẩm cần điều chỉnh. <Link to="/cart">Xem giỏ hàng</Link></p> :
      cart && cart.items.length === 0 ? <p>Giỏ đang trống. <Link to="/products">Xem sản phẩm</Link></p> :
      quote && cart && <div className="checkout-layout"><form className="checkout-form" onSubmit={(event) => void submit(event)}>
        <fieldset><legend>Nhận hàng</legend>
          <label><input type="radio" name="fulfillment" checked={method === 'PICKUP'}
            onChange={() => changeMethod('PICKUP')} /> Nhận tại cửa hàng</label>
          <label><input type="radio" name="fulfillment" checked={method === 'DELIVERY'}
            onChange={() => changeMethod('DELIVERY')} /> Giao hàng</label>
        </fieldset>
        <fieldset><legend>Thanh toán</legend>
          <label><input type="radio" name="payment" checked={paymentPreference ===
            (method === 'DELIVERY' ? 'COD' : 'PAY_AT_PICKUP')}
            onChange={() => { key.current = null; setPaymentPreference(
              method === 'DELIVERY' ? 'COD' : 'PAY_AT_PICKUP'); }} />
            {method === 'DELIVERY' ? 'Thanh toán khi nhận (COD)' : 'Thanh toán tại cửa hàng'}</label>
          <label><input type="radio" name="payment" checked={paymentPreference === 'BANK_TRANSFER'}
            onChange={() => { key.current = null; setPaymentPreference('BANK_TRANSFER'); }} />
            Chuyển khoản, chờ nhân viên đối chiếu</label>
        </fieldset>
        <label htmlFor="receiverName">Tên người nhận</label>
        <input id="receiverName" required minLength={2} maxLength={150} value={name}
          onChange={(event) => { key.current = null; setName(event.target.value); }} />
        <label htmlFor="receiverPhone">Số điện thoại</label>
        <input id="receiverPhone" required type="tel" minLength={8} maxLength={25} value={phone}
          onChange={(event) => { key.current = null; setPhone(event.target.value); }} />
        <label htmlFor="receiverEmail">Email nhận mã xác minh đơn hàng</label>
        <input id="receiverEmail" required type="email" maxLength={254} value={email}
          onChange={(event) => { key.current = null; setEmail(event.target.value); }} />
        {method === 'DELIVERY' && <><label htmlFor="shippingAddress">Địa chỉ giao hàng</label>
          <textarea id="shippingAddress" required maxLength={1000} value={address}
            onChange={(event) => { key.current = null; setAddress(event.target.value); }} /></>}
        <button className="primary-button" disabled={busy} type="submit">
          {busy ? 'Đang đặt hàng…' : 'Xác nhận đặt hàng'}</button>
      </form><aside className="checkout-quote"><h2>Báo giá hiện tại</h2>
        {quote.items.map((item) => <div key={item.sku}><span>{item.name} × {item.quantity}</span>
          <strong>{money(Number(item.lineTotal))}</strong></div>)}
        <div><span>Tiền hàng</span><strong>{money(Number(quote.subtotal))}</strong></div>
        {Number(quote.discountAmount) > 0 && (
          <div>
            <span>Giảm giá{quote.promotionCode ? ` (${quote.promotionCode})` : ''}</span>
            <strong>−{money(Number(quote.discountAmount))}</strong>
          </div>
        )}
        <div><span>Phí giao hàng</span><strong>{money(Number(quote.shippingFee))}</strong></div>
        <div><span>Thuế</span><strong>{money(Number(quote.taxAmount))}</strong></div>
        <div className="checkout-total"><span>Tổng cộng</span><strong>{money(Number(quote.total))}</strong></div>
        <div className="checkout-promo">
          <label htmlFor="promotionCode">Mã khuyến mãi (tối đa 1 mã/đơn)</label>
          <div className="checkout-promo-row">
            <input
              id="promotionCode"
              maxLength={80}
              disabled={promoBusy || busy}
              value={promoInput}
              onChange={(e) => { setPromoInput(e.target.value); setPromoError(''); }}
              placeholder="VD: ECO10"
            />
            <button type="button" disabled={promoBusy || busy} onClick={() => void applyPromo()}>
              {promoBusy ? 'Đang kiểm…' : 'Áp dụng mã'}
            </button>
            {appliedCode && (
              <button type="button" disabled={promoBusy || busy} onClick={() => void clearPromo()}>
                Bỏ mã
              </button>
            )}
          </div>
          {promoError && <p role="alert" className="form-error">{promoError}</p>}
          {quote.promotionCode && (
            <p role="status" className="checkout-promo-applied">
              Đang áp dụng mã {quote.promotionCode} — chỉ kiểm tra giá, chưa trừ lượt cho tới khi đặt hàng.
            </p>
          )}
        </div>
        <p>{quote.note}</p>
      </aside></div>}
  </main></div>;
}
