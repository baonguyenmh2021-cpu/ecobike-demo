import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { catalogPriceCents, fetchCatalog, fetchOptions, money, stockLabel } from './products.api';
import type { CatalogPage, Option } from './products.api';
import './products.css';
import ProductImage from './ProductImage';
import StoreHeader from './StoreHeader';

function categoryOptions(items: Option[], depth = 0): { id: string; label: string }[] {
  return items.flatMap((item) => [
    { id: item.id, label: `${'— '.repeat(depth)}${item.name}` },
    ...categoryOptions(item.children ?? [], depth + 1),
  ]);
}

export default function ProductListPage() {
  const [params, setParams] = useSearchParams();
  const [draft, setDraft] = useState(() => Object.fromEntries(params));
  const [page, setPage] = useState<CatalogPage | null>(null);
  const [categories, setCategories] = useState<Option[]>([]);
  const [brands, setBrands] = useState<Option[]>([]);
  const [types, setTypes] = useState<Option[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([fetchOptions('/categories'), fetchOptions('/brands'), fetchOptions('/vehicle-types')])
      .then(([c, b, t]) => { if (active) { setCategories(c.data); setBrands(b.data); setTypes(t.data); } })
      .catch(() => { if (active) setError('Không tải được bộ lọc. Vui lòng thử lại.'); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setDraft(Object.fromEntries(params));
    fetchCatalog(params).then((result) => { if (active) setPage(result); })
      .catch(() => { if (active) { setPage(null); setError('Không tải được sản phẩm. Vui lòng thử lại.'); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [params]);

  const update = (key: string, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const minimum = draft.minPrice ? catalogPriceCents(draft.minPrice) : null;
    const maximum = draft.maxPrice ? catalogPriceCents(draft.maxPrice) : null;
    if ((draft.minPrice && minimum === null) || (draft.maxPrice && maximum === null)) {
      setError('Giá cần là số không âm, tối đa 16 chữ số phần nguyên và 2 chữ số thập phân.'); return;
    }
    if (minimum !== null && maximum !== null && minimum > maximum) {
      setError('Giá từ không được lớn hơn giá đến.'); return;
    }
    const next = new URLSearchParams();
    for (const key of ['q', 'categoryId', 'vehicleTypeId', 'brandId', 'minPrice', 'maxPrice', 'sort']) {
      if (draft[key]) next.set(key, draft[key]);
    }
    setParams(next);
  };
  const goPage = (number: number) => {
    const next = new URLSearchParams(params); next.set('page', String(number)); setParams(next);
  };

  return <div className="store-page">
    <StoreHeader />
    <main className="store-main">
      <div className="store-heading"><p className="eyebrow">Khám phá EcoBike</p><h1>Chọn chiếc xe phù hợp với bạn.</h1><p>Tìm theo tên, danh mục và mức giá. Tình trạng hàng được cập nhật từ hệ thống kho.</p></div>
      <div className="store-layout"><aside className="filters"><h2>Tìm và lọc</h2><form onSubmit={submit}>
        <label>Tên hoặc mã SKU<input value={draft.q ?? ''} onChange={(e) => update('q', e.target.value)} placeholder="Ví dụ: xe đạp" /></label>
        <label>Danh mục<select value={draft.categoryId ?? ''} onChange={(e) => update('categoryId', e.target.value)}><option value="">Tất cả</option>{categoryOptions(categories).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        <label>Loại xe<select value={draft.vehicleTypeId ?? ''} onChange={(e) => update('vehicleTypeId', e.target.value)}><option value="">Tất cả</option>{types.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Thương hiệu<select value={draft.brandId ?? ''} onChange={(e) => update('brandId', e.target.value)}><option value="">Tất cả</option>{brands.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <div className="price-row"><label>Giá từ<input type="text" inputMode="decimal" value={draft.minPrice ?? ''} onChange={(e) => update('minPrice', e.target.value)} /></label><label>Giá đến<input type="text" inputMode="decimal" value={draft.maxPrice ?? ''} onChange={(e) => update('maxPrice', e.target.value)} /></label></div>
        <label>Sắp xếp<select value={draft.sort ?? 'newest'} onChange={(e) => update('sort', e.target.value)}><option value="newest">Mới nhất</option><option value="price_asc">Giá tăng dần</option><option value="price_desc">Giá giảm dần</option><option value="name_asc">Tên A–Z</option></select></label>
        <button className="primary-button" type="submit">Áp dụng bộ lọc</button><button className="reset-button" type="button" onClick={() => { setDraft({}); setParams(new URLSearchParams()); }}>Đặt lại</button>
      </form></aside>
      <section className="product-results" aria-live="polite"><div className="results-top"><h2>Sản phẩm</h2>{page && <span>{page.meta.totalItems} kết quả</span>}</div>
        {error && <p role="alert" className="form-error">{error}</p>}
        {loading ? <p>Đang tải sản phẩm…</p> : page?.items.length === 0 ? <div className="empty-results"><h3>Chưa có sản phẩm phù hợp</h3><p>Hãy thử từ khóa hoặc khoảng giá khác.</p><button onClick={() => { setDraft({}); setParams(new URLSearchParams()); }}>Đặt lại bộ lọc</button></div> : <div className="product-grid">{page?.items.map((item) => <article className="product-card" key={item.sku}><Link to={`/products/${encodeURIComponent(item.sku)}`}><div className="product-art"><ProductImage src={item.primary_image_url} alt={item.name} /></div><div className="product-copy"><span className="stock">{stockLabel(item.stock_status, item.available_quantity, item.product_kind)}</span><h3>{item.name}</h3><p className="sku">{item.sku}</p><strong>{money(item.list_price_exact??item.list_price)}</strong><span className="view-product">Xem chi tiết →</span></div></Link></article>)}</div>}
        {page && page.meta.totalPages > 1 && <div className="pagination"><button disabled={!page.meta.hasPrevious} onClick={() => goPage(page.meta.page - 1)}>Trang trước</button><span>Trang {page.meta.page} / {page.meta.totalPages}</span><button disabled={!page.meta.hasNext} onClick={() => goPage(page.meta.page + 1)}>Trang sau</button></div>}
      </section></div>
    </main>
  </div>;
}
