import {beforeEach,describe,expect,it,vi} from 'vitest';
import {render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {MemoryRouter} from 'react-router-dom';
import ProductListPage from '../../src/features/products/ProductListPage';
import {catalogPriceCents,fetchCatalog,fetchOptions,money,promotionDescription,type CatalogPage,type ProductDetail} from '../../src/features/products/products.api';
vi.mock('../../src/features/products/StoreHeader',()=>({default:()=>null}));
vi.mock('../../src/features/products/products.api',async original=>({...await original<typeof import('../../src/features/products/products.api')>(),fetchCatalog:vi.fn(),fetchOptions:vi.fn()}));
const empty:CatalogPage={items:[],meta:{page:1,limit:12,totalItems:0,totalPages:0,hasNext:false,hasPrevious:false}};
const offer:ProductDetail['promotionPreview'][number]={code:'EXACT',discountType:'FIXED',discountValue:10000000000000000,minOrder:10000000000000000,maxDiscount:10000000000000000,discountValueExact:'9999999999999999.99',minOrderExact:'9999999999999999.98',maxDiscountExact:'9999999999999999.99',endsAt:'2026-12-31T00:00:00Z'};
describe('UC04/05 exact catalogue and promotion display',()=>{
  beforeEach(()=>{vi.mocked(fetchCatalog).mockReset().mockResolvedValue(empty);vi.mocked(fetchOptions).mockReset().mockResolvedValue({data:[]});});
  it('renders exact fixed offer, minimum and cap despite rounded legacy JSON numbers',()=>{
    expect(promotionDescription(offer)).toBe('Giảm 9.999.999.999.999.999,99 ₫, tối đa 9.999.999.999.999.999,99 ₫ · Đơn từ 9.999.999.999.999.999,98 ₫');
  });
  it.each(['100.00','100','12.50','0.01'])('preserves percentage %s without losing integer zeroes',value=>{
    expect(promotionDescription({...offer,discountType:'PERCENTAGE',discountValueExact:value,minOrderExact:'0.00',maxDiscountExact:null})).toBe(`Giảm ${{'100.00':'100','100':'100','12.50':'12.5','0.01':'0.01'}[value]}%`);
  });
  it('keeps explicit nullable/zero values distinct and supports the older numeric API',()=>{
    expect(promotionDescription({...offer,minOrderExact:null,maxDiscountExact:'0.00'})).toBe('Giảm 9.999.999.999.999.999,99 ₫, tối đa 0 ₫');
    expect(promotionDescription({code:'OLD',discountType:'FIXED',discountValue:2000,minOrder:0,maxDiscount:null,endsAt:''})).toBe('Giảm 2.000 ₫');
    expect(catalogPriceCents('9999999999999999.99')).toBe(999999999999999999n);expect(catalogPriceCents('0001.2')).toBe(120n);expect(money('0.01')).toBe('0,01 ₫');
    for(const value of ['1e2','-1','1.001','10000000000000000','NaN',' 1'])expect(catalogPriceCents(value)).toBeNull();
  });
  it('blocks inverted adjacent huge prices locally and sends valid decimal strings unchanged',async()=>{
    const user=userEvent.setup();render(<MemoryRouter><ProductListPage/></MemoryRouter>);await screen.findByText('Chưa có sản phẩm phù hợp');
    await user.type(screen.getByLabelText('Giá từ'),'9999999999999999.99');await user.type(screen.getByLabelText('Giá đến'),'9999999999999999.98');await user.click(screen.getByRole('button',{name:'Áp dụng bộ lọc'}));expect(screen.getByRole('alert').textContent).toContain('Giá từ không được lớn hơn');expect(fetchCatalog).toHaveBeenCalledTimes(1);
    await user.clear(screen.getByLabelText('Giá đến'));await user.type(screen.getByLabelText('Giá đến'),'9999999999999999.99');await user.click(screen.getByRole('button',{name:'Áp dụng bộ lọc'}));await waitFor(()=>expect(fetchCatalog).toHaveBeenCalledTimes(2));const sent=vi.mocked(fetchCatalog).mock.calls[1][0];expect(sent.get('minPrice')).toBe('9999999999999999.99');expect(sent.get('maxPrice')).toBe('9999999999999999.99');
  });
  it('rejects invalid/exponent decimal filters without making a request and reset remains usable',async()=>{
    const user=userEvent.setup();render(<MemoryRouter><ProductListPage/></MemoryRouter>);await screen.findByText('Chưa có sản phẩm phù hợp');
    for(const value of ['1e3','1.001','-1']){await user.clear(screen.getByLabelText('Giá từ'));await user.type(screen.getByLabelText('Giá từ'),value);await user.click(screen.getByRole('button',{name:'Áp dụng bộ lọc'}));expect(screen.getByRole('alert').textContent).toContain('Giá cần là số không âm');expect(fetchCatalog).toHaveBeenCalledTimes(1);}
    await user.click(screen.getByRole('button',{name:/^Đặt lại$/}));expect((screen.getByLabelText('Giá từ') as HTMLInputElement).value).toBe('');
  });
});
