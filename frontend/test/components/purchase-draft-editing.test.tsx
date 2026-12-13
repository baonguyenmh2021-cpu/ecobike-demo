import {beforeEach,describe,expect,it,vi} from 'vitest';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {Link,MemoryRouter,Route,Routes} from 'react-router-dom';
import EditPurchaseOrderPage from '../../src/features/procurement/EditPurchaseOrderPage';
import * as api from '../../src/features/procurement/procurement.api';
import {getSession,type AuthSession} from '../../src/features/auth/auth.api';
import {ApiRequestError} from '../../src/services/http-client';
vi.mock('../../src/features/procurement/procurement.api',async original=>({...await original<typeof import('../../src/features/procurement/procurement.api')>(),purchaseDetail:vi.fn(),purchaseOptions:vi.fn(),editDraftPurchase:vi.fn()}));
vi.mock('../../src/features/auth/auth.api',()=>({getSession:vi.fn()}));
const original:api.PurchaseDetail={id:'1',code:'PO1',status:'DRAFT',version:1,total:'200.50',supplierId:'9',supplier:'Original supplier',createdAt:'2026-12-01T00:00:00Z',approvedAt:null,approval:null,transmission:null,
  lines:[{id:'11',productId:'3',sku:'DRAFT-SKU',name:'Original accessory',quantity:2,received:0,unitCost:'100.25',total:'200.50'}]};
function mount(){render(<MemoryRouter initialEntries={['/management/purchase-orders/1/edit']}><Link to="/elsewhere">Đi nơi khác</Link><Routes>
  <Route path="/management/purchase-orders/:id/edit" element={<EditPurchaseOrderPage/>}/><Route path="/management/purchase-orders/:id" element={<h1>Chi tiết đã lưu</h1>}/><Route path="/elsewhere" element={<h1>Trang khác</h1>}/>
  </Routes></MemoryRouter>);}
async function ready(){mount();await screen.findByLabelText('Lý do sửa đơn nháp');fireEvent.change(screen.getByLabelText('Lý do sửa đơn nháp'),{target:{value:'Confirmed draft edit reason'}});}
const save=()=>screen.getByRole('button',{name:'Lưu thay đổi bản nháp'});
const submit=()=>fireEvent.submit(save().closest('form')!);
describe('UC31 draft editing recovery',()=>{
  beforeEach(()=>{vi.resetAllMocks();vi.mocked(api.purchaseDetail).mockResolvedValue(original);vi.mocked(api.purchaseOptions).mockResolvedValue({products:[{id:'3',sku:'DRAFT-SKU',name:'Original accessory'}],suppliers:[],managerLimit:'50000000'});vi.mocked(getSession).mockResolvedValue({csrfToken:'test-csrf'} as AuthSession);});
  it('hydrates source prices and keeps the current supplier available when absent from the limited search page',async()=>{
    await ready();expect((screen.getByLabelText('Nhà cung cấp') as HTMLSelectElement).value).toBe('9');expect((screen.getByLabelText('Số lượng DRAFT-SKU') as HTMLInputElement).value).toBe('2');
    expect((screen.getByLabelText('Đơn giá DRAFT-SKU') as HTMLInputElement).value).toBe('100.25');expect(screen.getByText('200,50 ₫')).toBeTruthy();expect(api.editDraftPurchase).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Tìm danh mục'}));await waitFor(()=>expect(api.purchaseOptions).toHaveBeenCalledTimes(2));expect((screen.getByLabelText('Nhà cung cấp') as HTMLSelectElement).value).toBe('9');
  });
  it('blocks non-DRAFT direct navigation without rendering mutation controls',async()=>{
    vi.mocked(api.purchaseDetail).mockResolvedValue({...original,status:'SUBMITTED'});mount();await screen.findByRole('heading',{name:'Đơn không còn là bản nháp'});expect(screen.queryByRole('button',{name:'Lưu thay đổi bản nháp'})).toBeNull();expect(api.purchaseOptions).not.toHaveBeenCalled();
  });
  it('sends exact intent once on a burst and returns to real detail only after confirmed success',async()=>{
    let resolve!:(value:Awaited<ReturnType<typeof api.editDraftPurchase>>)=>void;vi.mocked(api.editDraftPurchase).mockReturnValue(new Promise(r=>{resolve=r;}));await ready();
    fireEvent.change(screen.getByLabelText('Số lượng DRAFT-SKU'),{target:{value:'3'}});await act(async()=>{submit();submit();});expect(api.editDraftPurchase).toHaveBeenCalledTimes(1);
    expect(api.editDraftPurchase).toHaveBeenCalledWith('1',{supplierId:'9',expectedVersion:1,reason:'Confirmed draft edit reason',lines:[{productId:'3',quantity:3,unitCost:'100.25'}]},'test-csrf',expect.any(String));
    await act(async()=>{resolve({id:'1',status:'DRAFT',version:2,total:'300.75'});});await screen.findByRole('heading',{name:'Chi tiết đã lưu'});
  });
  it('requires explicit fresh read after 409 and reuses the unchanged original key without automatic retry',async()=>{
    vi.mocked(api.editDraftPurchase).mockRejectedValueOnce(new ApiRequestError('Source changed',409)).mockResolvedValueOnce({id:'1',status:'DRAFT',version:2,total:'200.50'});await ready();await act(async()=>{submit();});
    expect(screen.getByRole('alert').textContent).toContain('Tải lại đơn');expect((save() as HTMLButtonElement).disabled).toBe(true);const key=vi.mocked(api.editDraftPurchase).mock.calls[0][3];
    fireEvent.click(screen.getByRole('button',{name:'Tải lại đơn'}));await waitFor(()=>expect((save() as HTMLButtonElement).disabled).toBe(false));expect(api.editDraftPurchase).toHaveBeenCalledTimes(1);
    expect((screen.getByLabelText('Lý do sửa đơn nháp') as HTMLTextAreaElement).value).toBe('Confirmed draft edit reason');await act(async()=>{submit();});expect(vi.mocked(api.editDraftPurchase).mock.calls[1][3]).toBe(key);
  });
  it('a failed refresh preserves the disabled gate and typed intent; a later committed read replaces the source version',async()=>{
    vi.mocked(api.editDraftPurchase).mockRejectedValue(new TypeError('Response lost'));await ready();await act(async()=>{submit();});
    vi.mocked(api.purchaseDetail).mockRejectedValueOnce(new Error('Read unavailable'));fireEvent.click(screen.getByRole('button',{name:'Tải lại đơn'}));await screen.findByText('Read unavailable');expect((save() as HTMLButtonElement).disabled).toBe(true);expect((screen.getByLabelText('Lý do sửa đơn nháp') as HTMLTextAreaElement).value).toBe('Confirmed draft edit reason');
    vi.mocked(api.purchaseDetail).mockResolvedValue({...original,version:2,lines:[{...original.lines[0],quantity:4}],total:'401.00'});fireEvent.click(screen.getByRole('button',{name:'Tải lại đơn'}));await waitFor(()=>expect((screen.getByLabelText('Số lượng DRAFT-SKU') as HTMLInputElement).value).toBe('4'));
    expect((screen.getByLabelText('Lý do sửa đơn nháp') as HTMLTextAreaElement).value).toBe('');expect(api.editDraftPurchase).toHaveBeenCalledTimes(1);
  });
  it('does not send after navigation while session preflight is pending',async()=>{
    let resolve!:(value:AuthSession)=>void;vi.mocked(getSession).mockReturnValue(new Promise(r=>{resolve=r;}));await ready();await act(async()=>{submit();});fireEvent.click(screen.getByRole('link',{name:'Đi nơi khác'}));await screen.findByRole('heading',{name:'Trang khác'});
    await act(async()=>{resolve({csrfToken:'late'} as AuthSession);});expect(api.editDraftPurchase).not.toHaveBeenCalled();
  });
  it('ignores late saved responses after leaving the editor',async()=>{
    let resolve!:(value:Awaited<ReturnType<typeof api.editDraftPurchase>>)=>void;vi.mocked(api.editDraftPurchase).mockReturnValue(new Promise(r=>{resolve=r;}));await ready();await act(async()=>{submit();});fireEvent.click(screen.getByRole('link',{name:'Đi nơi khác'}));await screen.findByRole('heading',{name:'Trang khác'});
    await act(async()=>{resolve({id:'1',status:'DRAFT',version:2,total:'200.50'});});expect(screen.getByRole('heading',{name:'Trang khác'})).toBeTruthy();expect(screen.queryByRole('heading',{name:'Chi tiết đã lưu'})).toBeNull();
  });
});
