import { getJson } from '../../services/http-client';

export type CatalogItem = {
  id: number; sku: string; name: string; list_price: number; list_price_exact?:string; stock_status: string;
  primary_image_url: string | null; can_add_to_cart: boolean; product_kind: string;
};
export type CatalogPage = { items: CatalogItem[]; meta: {
  page: number; limit: number; totalItems: number; totalPages: number;
  hasNext: boolean; hasPrevious: boolean;
} };
export type ProductDetail = {
  sku: string; name: string; listPrice: number; listPriceExact?:string; description: string | null;
  stockStatus: string; canAddToCart: boolean; categoryName: string;
  brandName: string | null; vehicleTypeName: string | null; color: string | null;
  warrantyMonths: number | null; batteryWarrantyMonths: number | null;
  warrantyPolicyVersion: string | null;
  bicycleSpecs: Record<string, string | number | null> | null;
  electricSpecs: Record<string, string | number | boolean | null> | null;
  images: { url: string; alt: string; isPrimary: boolean }[];
  promotionPreview: { code: string; discountType: string; discountValue: number;
    discountValueExact?: string; minOrderExact?: string | null; maxDiscountExact?: string | null;
    minOrder: number | null; maxDiscount: number | null; endsAt: string }[];
};
export type Option = { id: string; name: string; children?: Option[] };

export function catalogPriceCents(value: string): bigint | null {
  if (!/^\d{1,16}(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function promotionDescription(promotion: ProductDetail['promotionPreview'][number]): string {
  const discount = promotion.discountValueExact ?? promotion.discountValue;
  const cap = promotion.maxDiscountExact === undefined ? promotion.maxDiscount : promotion.maxDiscountExact;
  const minimum = promotion.minOrderExact === undefined ? promotion.minOrder : promotion.minOrderExact;
  const percentage = typeof discount === 'string' && discount.includes('.') ? discount.replace(/0+$/, '').replace(/\.$/, '') : discount;
  return `${promotion.discountType === 'PERCENTAGE' ? `Giảm ${percentage}%` : `Giảm ${money(discount)}`}`
    + (cap !== null ? `, tối đa ${money(cap)}` : '')
    + (minimum !== null && (typeof minimum === 'string' ? catalogPriceCents(minimum) !== 0n : minimum !== 0) ? ` · Đơn từ ${money(minimum)}` : '');
}

export const money = (value: number|string) => {if(typeof value==='number')return `${new Intl.NumberFormat('vi-VN').format(value)} ₫`;const [whole,fraction='']=value.split('.');return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g,'.')}${fraction&&Number(fraction)?','+fraction:''} ₫`};
export const stockLabel = (value: string) => ({
  IN_STOCK: 'Còn hàng', LOW_STOCK: 'Sắp hết hàng',
  OUT_OF_STOCK: 'Hết hàng', UNKNOWN: 'Đang cập nhật',
}[value] ?? 'Đang cập nhật');

export function fetchCatalog(params: URLSearchParams) {
  return getJson<CatalogPage>(`/products?${params.toString()}`);
}
export function fetchProduct(sku: string) {
  return getJson<{ data: ProductDetail }>(`/products/${encodeURIComponent(sku)}`);
}
export function fetchOptions(path: string) {
  return getJson<{ data: Option[] }>(path);
}
