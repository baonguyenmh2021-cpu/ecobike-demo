import {expect,it,vi} from 'vitest';
import {render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import CartPage from '../../src/features/cart/CartPage';
import {getCart} from '../../src/features/cart/cart.api';
vi.mock('../../src/features/products/StoreHeader',()=>({default:()=> <header>EcoBike</header>}));
vi.mock('../../src/features/cart/cart.api',()=>({getCart:vi.fn(),removeCartItem:vi.fn(),updateCartItem:vi.fn()}));
it('cart renders exact decimal strings beyond Number precision for unit price, line total and subtotal',async()=>{
 vi.mocked(getCart).mockResolvedValue({guest:false,items:[{id:'1',sku:'EXACT-PRICE',name:'Phụ kiện giá chính xác',quantity:2,unitPrice:'900719925474099.91',available:3,canCheckout:true,imageUrl:null,lineTotal:'1801439850948199.82'}],subtotal:'1801439850948199.82',canCheckout:true,csrfToken:'test-only',note:'Giỏ chưa giữ hàng.'});
 render(<MemoryRouter><CartPage/></MemoryRouter>);await screen.findByText('Đơn giá hiện tại: 900.719.925.474.099,91 ₫');expect(screen.getAllByText('1.801.439.850.948.199,82 ₫')).toHaveLength(2);
});
