import { Link } from 'react-router-dom';

export default function StoreHeader() {
  return <header className="store-header">
    <Link className="brand" to="/">ECOBIKE <span>STORE</span></Link>
    <nav aria-label="Điều hướng cửa hàng">
      <Link to="/products">Sản phẩm</Link>
      <Link to="/cart">Giỏ hàng</Link>
      <Link to="/track-order">Đơn hàng</Link>
      <Link to="/warranty/lookup">Bảo hành</Link>
      <Link to="/login">Tài khoản</Link>
    </nav>
  </header>;
}
