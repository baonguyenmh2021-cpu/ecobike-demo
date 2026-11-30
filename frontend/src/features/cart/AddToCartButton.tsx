import { useState } from 'react';
import { Link } from 'react-router-dom';
import { addCartItem, getCart } from './cart.api';

export default function AddToCartButton({ sku }: { sku: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);

  async function add() {
    setBusy(true); setError(''); setAdded(false);
    try {
      const cart = await getCart();
      const existing = cart.items.find((item) => item.sku === sku);
      await addCartItem(sku, (existing?.quantity ?? 0) + 1, cart.csrfToken);
      setAdded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể thêm vào giỏ hàng.');
    } finally { setBusy(false); }
  }

  return <div className="add-to-cart"><button className="primary-button" type="button"
    disabled={busy} onClick={() => void add()}>{busy ? 'Đang thêm…' : 'Thêm vào giỏ'}</button>
    {added && <p role="status">Đã thêm vào giỏ. <Link to="/cart">Xem giỏ hàng</Link></p>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </div>;
}
