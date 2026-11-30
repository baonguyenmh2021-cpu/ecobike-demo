import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { fetchProduct, money, stockLabel } from './products.api';
import type { ProductDetail } from './products.api';
import './products.css';
import ProductImage from './ProductImage';

export default function ProductDetailPage() {
  const { sku = '' } = useParams();
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [activeImage, setActiveImage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true; setLoading(true); setError(''); setProduct(null); setActiveImage(0);
    fetchProduct(sku).then((result) => { if (active) setProduct(result.data); })
      .catch(() => { if (active) setError('Sản phẩm không còn được công khai hoặc không thể tải lúc này.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [sku]);
  const specs = product?.bicycleSpecs ?? product?.electricSpecs;
  const specLabels: Record<string, string> = { frameMaterial: 'Chất liệu khung', gearCount: 'Số cấp số', brakeType: 'Phanh', frameSize: 'Cỡ khung', wheelSizeIn: 'Cỡ bánh (inch)', batteryType: 'Loại pin', voltage: 'Điện áp', capacity: 'Dung lượng', motorPower: 'Công suất động cơ', rangeKm: 'Quãng đường (km)', requiresPlate: 'Yêu cầu biển số', motorWarrantyMonths: 'Bảo hành động cơ (tháng)' };
  return <div className="store-page"><header className="store-header"><Link className="brand" to="/products">ECOBIKE <span>STORE</span></Link><nav><Link to="/products">Sản phẩm</Link><Link to="/login">Tài khoản</Link></nav></header><main className="store-main detail-main"><Link className="back-link" to="/products">← Tất cả sản phẩm</Link>
    {loading && <p>Đang tải chi tiết…</p>}{error && <div role="alert"><p>{error}</p><Link to="/products">Quay lại danh sách</Link></div>}
    {product && <><div className="detail-layout"><div><div className="detail-art"><ProductImage src={product.images[activeImage]?.url} alt={product.images[activeImage]?.alt ?? product.name} /></div>{product.images.length > 1 && <div className="thumbs">{product.images.map((image, index) => <button key={`${image.url}-${index}`} className={index === activeImage ? 'selected' : ''} onClick={() => setActiveImage(index)} aria-label={`Xem ảnh ${index + 1}`}><ProductImage src={image.url} alt={image.alt} compact /></button>)}</div>}</div><div className="detail-copy"><p className="eyebrow">{product.categoryName}{product.vehicleTypeName ? ` / ${product.vehicleTypeName}` : ''}</p><h1>{product.name}</h1><p className="sku">Mã sản phẩm: {product.sku}</p><p className="detail-price">{money(product.listPrice)}</p><span className="stock">{stockLabel(product.stockStatus)}</span><p className="detail-description">{product.description || 'Thông tin sản phẩm đang được cập nhật.'}</p><dl>{product.brandName && <><dt>Thương hiệu</dt><dd>{product.brandName}</dd></>}{product.color && <><dt>Màu sắc</dt><dd>{product.color}</dd></>}{product.warrantyMonths !== null && <><dt>Bảo hành xe</dt><dd>{product.warrantyMonths} tháng</dd></>}{product.batteryWarrantyMonths !== null && <><dt>Bảo hành pin</dt><dd>{product.batteryWarrantyMonths} tháng</dd></>}{product.warrantyPolicyVersion && <><dt>Phiên bản chính sách</dt><dd>{product.warrantyPolicyVersion}</dd></>}</dl><p className="purchase-note">Giá niêm yết chưa gồm VAT và phí giao hàng. Giá cuối được xác nhận khi đặt hàng.</p>{product.canAddToCart && <p className="purchase-note">Giỏ hàng đang được hoàn thiện; vui lòng liên hệ cửa hàng để được hỗ trợ mua xe.</p>}</div></div>{specs && <section className="spec-section"><h2>Thông số kỹ thuật</h2><dl>{Object.entries(specs).filter(([, value]) => value !== null).map(([key, value]) => <div key={key}><dt>{specLabels[key] ?? key}</dt><dd>{typeof value === 'boolean' ? value ? 'Có' : 'Không' : value}</dd></div>)}</dl></section>}{product.promotionPreview.length > 0 && <section className="promotion-section"><h2>Ưu đãi tham khảo</h2><p>Ưu đãi chỉ được xác nhận khi đặt hàng và đáp ứng điều kiện chương trình.</p>{product.promotionPreview.map((promotion) => <div className="promotion-row" key={promotion.code}><strong>{promotion.code}</strong><span>{promotion.discountType === 'PERCENTAGE' ? `Giảm ${promotion.discountValue}%` : `Giảm ${money(promotion.discountValue)}`}{promotion.maxDiscount !== null ? `, tối đa ${money(promotion.maxDiscount)}` : ''}{promotion.minOrder ? ` · Đơn từ ${money(promotion.minOrder)}` : ''}</span></div>)}</section>}</>}
  </main></div>;
}
