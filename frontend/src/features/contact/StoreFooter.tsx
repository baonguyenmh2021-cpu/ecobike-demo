import {Link,useLocation} from 'react-router-dom';
import './contact.css';

export const supportEmail='baonguyenmh2021@gmail.com';
const groups=[
 {title:'EcoBike',links:[['Khám phá cửa hàng','/'],['Xe & phụ kiện','/products'],['Liên hệ','/contact']]},
 {title:'Mua hàng',links:[['Giỏ hàng','/cart'],['Tra cứu đơn hàng','/track-order'],['Tài khoản của tôi','/account']]},
 {title:'Chăm sóc sau mua',links:[['Tra cứu bảo hành','/warranty/lookup'],['Yêu cầu bảo hành','/warranty/request'],['Phản hồi & đổi trả','/track-order']]},
];
export default function StoreFooter(){
 const {pathname}=useLocation();
 if(/^\/(management|pos)(\/|$)/.test(pathname)||['/login','/register','/verify-account','/forgot-password','/reset-password','/change-password','/system-check'].includes(pathname))return null;
 return <footer className="store-footer" aria-label="Thông tin EcoBike"><div className="store-footer-inner">
  <div className="store-footer-columns">{groups.map(group=><nav key={group.title} aria-label={`Cuối trang: ${group.title}`}><h2>{group.title}</h2><ul>{group.links.map(([label,to])=><li key={label}><Link to={to}>{label}</Link></li>)}</ul></nav>)}
   <section className="store-footer-connect" aria-labelledby="footer-connect-title"><h2 id="footer-connect-title">Kết nối</h2><a href={`mailto:${supportEmail}`}>Email EcoBike <span aria-hidden="true">↗</span></a><p>{supportEmail}</p><p>Gửi câu hỏi về sản phẩm hoặc cần hỗ trợ sau mua.</p></section>
  </div>
  <div className="store-footer-bottom"><div><Link className="store-footer-brand" to="/">ECOBIKE<span>ÁI NGHĨA</span></Link><p>Xe đạp, xe điện và phụ kiện.</p></div><p>Giá và tình trạng hàng được xác nhận lại khi đặt hàng.</p><button type="button" onClick={()=>window.scrollTo({top:0,behavior:'instant'})} aria-label="Về đầu trang">↑ <span>Đầu trang</span></button></div>
 </div></footer>;
}
