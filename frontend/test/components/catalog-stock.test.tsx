import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProductListPage from '../../src/features/products/ProductListPage';
import ProductDetailPage from '../../src/features/products/ProductDetailPage';
import StoreHomePage from '../../src/features/products/StoreHomePage';
import { fetchCatalog, fetchOptions, fetchProduct, stockLabel, type ProductDetail } from '../../src/features/products/products.api';

vi.mock('../../src/features/products/StoreHeader', () => ({ default: () => null }));
vi.mock('../../src/features/cart/AddToCartButton', () => ({ default: () => <button>Thêm vào giỏ</button> }));
vi.mock('../../src/features/products/products.api', async original => ({ ...await original<typeof import('../../src/features/products/products.api')>(), fetchCatalog: vi.fn(), fetchOptions: vi.fn(), fetchProduct: vi.fn() }));

const detail: ProductDetail = {
  sku: 'COUNT-TEST', name: 'Xe thử số lượng', productKind: 'VEHICLE', listPrice: 14450000,
  stockStatus: 'LOW_STOCK', availableQuantity: 2, canAddToCart: true, categoryName: 'Xe đạp',
  description: null, brandName: null, vehicleTypeName: null, color: null,
  warrantyMonths: null, batteryWarrantyMonths: null, warrantyPolicyVersion: null,
  bicycleSpecs: null, electricSpecs: null, images: [], promotionPreview: [],
};

describe('Customer stock quantity', () => {
  beforeEach(() => {
    vi.mocked(fetchOptions).mockResolvedValue({ data: [] });
    vi.mocked(fetchProduct).mockResolvedValue({ data: detail });
    vi.mocked(fetchCatalog).mockResolvedValue({ items: [{
      id: 1, sku: detail.sku, name: detail.name, list_price: detail.listPrice, stock_status: 'LOW_STOCK',
      available_quantity: 2, product_kind: 'VEHICLE', primary_image_url: null, can_add_to_cart: true,
    }], meta: { page: 1, limit: 12, totalItems: 1, totalPages: 1, hasNext: false, hasPrevious: false } });
  });

  it.each([ProductListPage, StoreHomePage])('shows exact orderable vehicle count in public cards', async Page => {
    render(<MemoryRouter><Page /></MemoryRouter>);
    expect(await screen.findByText('Sắp hết — còn 2 chiếc')).toBeTruthy();
  });

  it('shows quantity and explains when stock is rechecked on the detail page', async () => {
    render(<MemoryRouter><ProductDetailPage /></MemoryRouter>);
    expect(await screen.findByText('Sắp hết — còn 2 chiếc')).toBeTruthy();
    expect(screen.getByText('Số lượng có thể đặt tại thời điểm xem, được kiểm tra lại khi đặt hàng.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Thêm vào giỏ' })).toBeTruthy();
  });

  it.each([
    { stockStatus: 'OUT_OF_STOCK', availableQuantity: 0, label: 'Hết hàng · 0 chiếc' },
    { stockStatus: 'UNKNOWN', availableQuantity: null, label: 'Đang cập nhật số lượng' },
  ])('does not offer purchase for $stockStatus', async state => {
    vi.mocked(fetchProduct).mockResolvedValue({ data: { ...detail, ...state, canAddToCart: false } });
    render(<MemoryRouter><ProductDetailPage /></MemoryRouter>);
    expect(await screen.findByText(state.label)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thêm vào giỏ' })).toBeNull();
  });

  it('formats accessories, preserves missing-server compatibility and never invents invalid stock', () => {
    expect(stockLabel('IN_STOCK', 1234, 'ACCESSORY')).toBe('Còn 1.234 sản phẩm');
    expect(stockLabel('IN_STOCK', 8, 'VEHICLE')).toBe('Còn 8 chiếc');
    expect(stockLabel('LOW_STOCK')).toBe('Sắp hết hàng');
    for (const value of [null, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(stockLabel('IN_STOCK', value)).toBe('Đang cập nhật số lượng');
  });
});
