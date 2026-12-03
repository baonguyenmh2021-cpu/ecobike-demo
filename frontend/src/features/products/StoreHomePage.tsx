import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ProductImage from './ProductImage';
import StoreHeader from './StoreHeader';
import { fetchCatalog, fetchOptions, money, stockLabel } from './products.api';
import type { CatalogItem, Option } from './products.api';
import './products.css';
import './store-home.css';

type HomeData = { categories: Option[]; products: CatalogItem[]; total: number };

function BicycleArtwork() {
  return <svg className="home-bicycle" viewBox="0 0 900 520" role="img" aria-label="Minh họa xe đạp EcoBike">
    <circle cx="223" cy="355" r="129" fill="none" stroke="currentColor" strokeWidth="11" />
    <circle cx="687" cy="355" r="129" fill="none" stroke="currentColor" strokeWidth="11" />
    <circle cx="223" cy="355" r="16" fill="currentColor" /><circle cx="687" cy="355" r="16" fill="currentColor" />
    <path d="M223 355 363 150 481 355H223L364 151M481 355 623 181 687 355M623 181H548M363 150H302M473 355h72" fill="none" stroke="currentColor" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M348 135h61M536 169h99l23-29" fill="none" stroke="currentColor" strokeWidth="16" strokeLinecap="round" />
    <path d="M105 484h678" fill="none" stroke="currentColor" strokeWidth="2" opacity=".22" />
  </svg>;
}

export default function StoreHomePage() {
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    Promise.all([fetchOptions('/categories'), fetchCatalog(new URLSearchParams({ limit: '4' }))])
      .then(([categories, catalog]) => {
        if (active) setData({ categories: categories.data, products: catalog.items, total: catalog.meta.totalItems });
      })
      .catch(() => { if (active) { setData(null); setError('Không tải được cửa hàng. Vui lòng thử lại.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);

  return <div className="store-page home-page">
    <StoreHeader />
    <main>
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero-copy">
          <p className="eyebrow">EcoBike · Cửa hàng xe và phụ kiện</p>
          <h1 id="home-title">Chuyển động theo cách của bạn.</h1>
          <p>Khám phá các mẫu xe và phụ kiện đang được bán. Xem giá niêm yết, thông số và tình trạng hàng trước khi chọn.</p>
          <Link className="home-primary-link" to="/products">Khám phá sản phẩm <span aria-hidden="true">↗</span></Link>
        </div>
        <div className="home-hero-art"><span className="home-art-label">ECOBIKE / 01</span><BicycleArtwork /><span className="home-art-caption">Mỗi hành trình bắt đầu từ một lựa chọn phù hợp.</span></div>
      </section>

      <div className="home-content">
        {error && <div role="alert" className="home-error"><p>{error}</p><button type="button" onClick={() => setAttempt((value) => value + 1)}>Thử lại</button></div>}
        <section className="home-section" aria-labelledby="category-title">
          <div className="home-section-heading"><div><p className="eyebrow">Tìm theo nhu cầu</p><h2 id="category-title">Danh mục sản phẩm</h2></div><Link to="/products">Xem tất cả <span aria-hidden="true">→</span></Link></div>
          {loading ? <p aria-live="polite">Đang tải danh mục…</p> : data?.categories.length ? <div className="home-categories">{data.categories.map((category, index) => <Link key={category.id} to={`/products?categoryId=${encodeURIComponent(category.id)}`} className="home-category"><span className="home-category-index">{String(index + 1).padStart(2, '0')}</span><strong>{category.name}</strong><span aria-hidden="true">↗</span></Link>)}</div> : !error && <p>Chưa có danh mục để hiển thị.</p>}
        </section>

        <section className="home-section" aria-labelledby="recent-title">
          <div className="home-section-heading"><div><p className="eyebrow">Từ danh mục đang bán</p><h2 id="recent-title">Sản phẩm mới cập nhật</h2></div>{data && <span>{data.total} sản phẩm đang bán</span>}</div>
          {loading ? <p aria-live="polite">Đang tải sản phẩm…</p> : data?.products.length ? <div className="home-products">{data.products.map((product) => <Link className="home-product" to={`/products/${encodeURIComponent(product.sku)}`} key={product.sku}><div className="home-product-art"><ProductImage src={product.primary_image_url} alt={product.name} /></div><div className="home-product-info"><span className="stock">{stockLabel(product.stock_status)}</span><h3>{product.name}</h3><p>{product.sku}</p><strong>{money(product.list_price_exact??product.list_price)}</strong></div></Link>)}</div> : !error && <p>Chưa có sản phẩm đang bán.</p>}
          <Link className="home-browse-link" to="/products">Xem toàn bộ sản phẩm <span aria-hidden="true">→</span></Link>
        </section>
      </div>
    </main>
    <footer className="home-footer"><span>ECOBIKE</span><p>Thông tin giá và tồn kho được xác nhận lại khi đặt hàng.</p><Link to="/products">Xem sản phẩm</Link></footer>
  </div>;
}
