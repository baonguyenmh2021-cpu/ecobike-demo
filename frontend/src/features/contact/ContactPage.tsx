import {Link} from 'react-router-dom';
import StoreHeader from '../products/StoreHeader';
import {supportEmail} from './StoreFooter';
import '../products/products.css';
import './contact.css';

export default function ContactPage(){
 return <div className="store-page"><StoreHeader/><main className="contact-main" id="contact-main">
  <nav className="contact-breadcrumb" aria-label="Đường dẫn trang"><Link to="/">Trang chủ</Link><span aria-hidden="true">/</span><span>Liên hệ</span></nav>
  <header className="contact-intro"><p className="eyebrow">Liên hệ EcoBike</p><h1>Bạn cần hỗ trợ<br/>điều gì hôm nay?</h1><p>Từ chọn một chiếc xe phù hợp đến chăm sóc sau mua, hãy chọn kênh hỗ trợ bên dưới để bắt đầu.</p></header>
  <section className="contact-grid" aria-labelledby="contact-email-title">
   <div className="contact-email-panel"><span className="contact-section-number" aria-hidden="true">01 / KẾT NỐI</span><h2 id="contact-email-title">Trao đổi cùng EcoBike</h2><p>Cần tư vấn sản phẩm hoặc có câu hỏi khác? Gửi email cho chúng tôi, kèm tên sản phẩm hoặc mã đơn nếu có.</p><a className="contact-email-address" href={`mailto:${supportEmail}`}>{supportEmail}</a><a className="contact-email-button" href={`mailto:${supportEmail}?subject=${encodeURIComponent('Cần hỗ trợ từ EcoBike')}`}>Viết email <span aria-hidden="true">↗</span></a><p className="contact-email-note">Mở ứng dụng email trên thiết bị của bạn. Vui lòng không gửi mật khẩu hoặc mã OTP.</p></div>
   <div className="contact-help-panel"><span className="contact-section-number" aria-hidden="true">02 / HỖ TRỢ NHANH</span><h2>Đúng nơi bạn cần</h2>
    <Link className="contact-help-link" to="/products"><span><strong>Tìm xe & phụ kiện</strong><span>Xem giá, thông số và các sản phẩm đang bán.</span></span><span aria-hidden="true">↗</span></Link>
    <Link className="contact-help-link" to="/track-order"><span><strong>Đơn hàng của bạn</strong><span>Tra cứu đơn, xác minh và theo dõi tiến độ.</span></span><span aria-hidden="true">↗</span></Link>
    <Link className="contact-help-link" to="/warranty/lookup"><span><strong>Bảo hành & chăm sóc xe</strong><span>Tra cứu bảo hành theo thông tin xe.</span></span><span aria-hidden="true">↗</span></Link>
    <p className="contact-location-note">Thông tin địa chỉ, số điện thoại và giờ mở cửa sẽ được cập nhật tại đây. Bạn có thể liên hệ qua email trước khi đến.</p>
   </div>
  </section>
  <section className="contact-faq" aria-labelledby="contact-faq-title"><div><p className="eyebrow">Trước khi liên hệ</p><h2 id="contact-faq-title">Một vài thông tin hữu ích</h2></div><div>
   <details><summary>Tôi cần chuẩn bị gì khi hỏi về đơn hàng?</summary><p>Chuẩn bị mã đơn và email đã dùng để đặt hàng. <Link to="/track-order">Trang tra cứu đơn</Link> sẽ hướng dẫn bước xác minh trước khi hiển thị thông tin riêng tư.</p></details>
   <details><summary>Tôi muốn gửi phản hồi hoặc yêu cầu đổi trả?</summary><p>Hãy <Link to="/track-order">tra cứu và xác minh đơn</Link> trước. Tại chi tiết đơn, chọn chức năng phản hồi hoặc đổi trả phù hợp với trạng thái đơn hàng.</p></details>
   <details><summary>Tôi cần thông tin gì để tra cứu bảo hành?</summary><p>Chuẩn bị số khung xe và làm theo hướng dẫn ở <Link to="/warranty/lookup">trang tra cứu bảo hành</Link>. Thời hạn và điều kiện áp dụng được kiểm tra theo hồ sơ của xe.</p></details>
  </div></section>
 </main></div>;
}
