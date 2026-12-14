import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { money } from '../products/products.api';
import StoreHeader from '../products/StoreHeader';
import { getCart, removeCartItem, updateCartItem, type Cart } from './cart.api';
import './cart.css';

export default function CartPage() {
  const [cart, setCart] = useState<Cart | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    getCart().then((value) => { if (active) { setCart(value);
      setQuantities(Object.fromEntries(value.items.map((item) => [item.sku, item.quantity]))); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Không thể tải giỏ hàng.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function change(sku: string, remove: boolean) {
    if (!cart) return;
    setBusy(sku); setError(''); setNotice('');
    try {
      const next = remove ? await removeCartItem(sku, cart.csrfToken) :
        await updateCartItem(sku, quantities[sku], cart.csrfToken);
      setCart(next);
      setQuantities(Object.fromEntries(next.items.map((item) => [item.sku, item.quantity])));
      setNotice(remove ? 'Đã bỏ sản phẩm khỏi giỏ.' : 'Đã cập nhật số lượng.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể cập nhật giỏ hàng.');
    } finally { setBusy(null); }
  }

  return <div className="store-page"><StoreHeader /><main className="store-main cart-main">
    <Link className="back-link" to="/products">← Tiếp tục xem sản phẩm</Link>
    <p className="eyebrow">Cửa hàng / Giỏ hàng</p><h1>Giỏ hàng của bạn</h1>
    {loading && <p role="status">Đang tải giỏ hàng…</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {notice && <p role="status" className="form-success">{notice}</p>}
    {cart && <><p className="cart-note">{cart.note}</p>
      {cart.guest===false&&<p><Link to="/cart/guest-transfer">Xem và chuyển giỏ trước khi đăng nhập</Link></p>}
      {cart.guest===true&&cart.items.length>0&&<p><Link to="/login?redirect=%2Fcart%2Fguest-transfer">Đăng nhập để chuyển giỏ này sang tài khoản</Link></p>}
      {cart.items.length === 0 ? <div className="cart-empty"><h2>Giỏ hàng đang trống</h2>
        <p>Chọn sản phẩm trong cửa hàng để bắt đầu.</p><Link to="/products">Xem sản phẩm</Link></div> :
        <div className="cart-layout"><div className="cart-items">
          {cart.items.map((item) => <article className="cart-item" key={item.sku}>
            <div><Link className="cart-item-name" to={`/products/${encodeURIComponent(item.sku)}`}>
              {item.name}</Link><p>Mã: {item.sku}</p><p>Đơn giá hiện tại: {money(item.unitPrice)}</p>
              {!item.canCheckout && <p role="alert" className="cart-unavailable">Sản phẩm không còn đủ hàng hoặc đã ngừng bán. Hãy giảm số lượng hoặc bỏ khỏi giỏ.</p>}</div>
            <div className="cart-item-actions"><label htmlFor={`cart-quantity-${item.id}`}>Số lượng</label>
              <input id={`cart-quantity-${item.id}`} type="number" min="1" max="100"
                value={quantities[item.sku] ?? item.quantity}
                onChange={(event) => setQuantities((current) => ({ ...current,
                  [item.sku]: Number(event.target.value) }))} />
              <button disabled={busy !== null || !Number.isInteger(quantities[item.sku]) ||
                quantities[item.sku] < 1 || quantities[item.sku] > 100}
                onClick={() => void change(item.sku, false)}>Cập nhật</button>
              <button className="cart-remove" disabled={busy !== null}
                onClick={() => void change(item.sku, true)}>Bỏ khỏi giỏ</button>
              <strong>{money(item.lineTotal)}</strong></div>
          </article>)}
        </div><aside className="cart-summary"><h2>Tạm tính</h2>
          <div><span>{cart.items.length} sản phẩm</span><strong>{money(cart.subtotal)}</strong></div>
          <p>Giá và tồn có thể thay đổi trước khi đặt hàng. Chưa gồm VAT và phí giao hàng.</p>
          {cart.canCheckout ? <Link className="cart-checkout" to="/checkout">Tiếp tục đặt hàng</Link> :
            <p>Có sản phẩm cần điều chỉnh trước khi đặt hàng.</p>}
        </aside></div>}
    </>}
  </main></div>;
}
