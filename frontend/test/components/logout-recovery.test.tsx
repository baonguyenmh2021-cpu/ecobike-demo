import {beforeEach,describe,expect,it,vi} from 'vitest';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {Link,MemoryRouter,Route,Routes,useLocation} from 'react-router-dom';
import CustomerAccountLayout from '../../src/features/customers/CustomerAccountLayout';
import {logout,type AuthSession} from '../../src/features/auth/auth.api';
import {useOptionalSession,type SessionContextValue} from '../../src/features/auth/session-context';
import {ApiRequestError} from '../../src/services/http-client';
vi.mock('../../src/features/auth/auth.api',()=>({logout:vi.fn(),getSession:vi.fn()}));
vi.mock('../../src/features/auth/session-context',()=>({useOptionalSession:vi.fn()}));
const customer:AuthSession={user:{id:'11',username:'customer-a',roleId:'2'},sessionScope:'FULL',permissions:['UC02','UC03','UC09'],csrfToken:'test-a-csrf',expiresAt:'2027-01-01T00:00:00Z'};
let context:SessionContextValue;
function Echo(){const location=useLocation();return <div data-testid="location">{location.pathname}</div>;}
function Application(){return <MemoryRouter initialEntries={['/account']}><Link to="/away">Rời màn hình</Link><Routes>
  <Route path="/account" element={<CustomerAccountLayout title="Tài khoản kiểm thử">{session=><><p data-testid="identity">{session.user.username}</p><input aria-label="Nội dung đang nhập" defaultValue="Giữ nội dung"/></>}</CustomerAccountLayout>}/>
  <Route path="*" element={<Echo/>}/></Routes></MemoryRouter>;}
async function confirm(){const user=userEvent.setup();await user.click(screen.getByRole('button',{name:'Đăng xuất trên tất cả thiết bị'}));await user.click(screen.getByRole('button',{name:'Xác nhận đăng xuất toàn bộ thiết bị'}));}
describe('UC02 logout uncertainty and detached callbacks',()=>{
  beforeEach(()=>{
    vi.resetAllMocks();context={status:'authenticated',session:customer,error:'',refreshSession:vi.fn(),markUnauthenticated:vi.fn(),handleAuthError:vi.fn().mockReturnValue(false)};
    vi.mocked(useOptionalSession).mockReturnValue(context);
  });
  it.each([
    {name:'transport',cause:new TypeError('Failed to fetch'),message:'Chưa nhận được kết quả đăng xuất'},
    {name:'timeout',cause:Object.assign(new Error('Timeout'),{name:'TimeoutError'}),message:'Chưa nhận được kết quả đăng xuất'},
    {name:'server',cause:new ApiRequestError('Hệ thống đang bận.',503),message:'Chưa xác nhận được kết quả đăng xuất'},
    {name:'csrf',cause:new ApiRequestError('Yêu cầu chưa được xác thực.',403),message:'Tải lại trang để cập nhật phiên'},
  ])('$name preserves the current screen/confirmation and provides actionable guidance without claiming success',async({cause,message})=>{
    vi.mocked(logout).mockRejectedValue(cause);render(<Application/>);await confirm();await waitFor(()=>expect(screen.getByRole('alert').textContent).toContain(message));expect((screen.getByLabelText('Nội dung đang nhập') as HTMLInputElement).value).toBe('Giữ nội dung');expect(context.markUnauthenticated).not.toHaveBeenCalled();expect((screen.getByRole('button',{name:'Xác nhận đăng xuất toàn bộ thiết bị'}) as HTMLButtonElement).disabled).toBe(false);
  });
  it('locks immediate duplicate attempts and permits one explicit retry after uncertainty',async()=>{
    let reject!:(cause:unknown)=>void;vi.mocked(logout).mockReturnValueOnce(new Promise((_,r)=>{reject=r;})).mockResolvedValueOnce(undefined);render(<Application/>);
    fireEvent.click(screen.getByRole('button',{name:'Đăng xuất trên tất cả thiết bị'}));const button=screen.getByRole('button',{name:'Xác nhận đăng xuất toàn bộ thiết bị'});await act(async()=>{fireEvent.click(button);fireEvent.click(button);});expect(logout).toHaveBeenCalledTimes(1);
    await act(async()=>{reject(new TypeError('Lost response'));});await screen.findByRole('alert');await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Xác nhận đăng xuất toàn bộ thiết bị'}));});expect(logout).toHaveBeenCalledTimes(2);expect(vi.mocked(logout).mock.calls.map(args=>args[0])).toEqual(['test-a-csrf','test-a-csrf']);expect(context.markUnauthenticated).toHaveBeenCalledTimes(1);expect(screen.getByTestId('location').textContent).toBe('/');
  });
  it.each(['success','401'] as const)('late account-A logout %s cannot change the current account-B UI/session',async outcome=>{
    let resolve!:()=>void,reject!:(cause:unknown)=>void;vi.mocked(logout).mockReturnValue(new Promise((r,j)=>{resolve=r;reject=j;}));const view=render(<Application/>);await confirm();
    const previous=context;context={...context,session:{...customer,user:{...customer.user,id:'12',username:'customer-b'},csrfToken:'test-b-csrf'},markUnauthenticated:vi.fn(),handleAuthError:vi.fn().mockReturnValue(true)};vi.mocked(useOptionalSession).mockReturnValue(context);view.rerender(<Application/>);await waitFor(()=>expect(screen.getByTestId('identity').textContent).toBe('customer-b'));
    await act(async()=>{if(outcome==='success')resolve();else reject(new ApiRequestError('Phiên cũ đã hết hạn.',401));});expect(previous.markUnauthenticated).not.toHaveBeenCalled();expect(previous.handleAuthError).not.toHaveBeenCalled();expect(context.markUnauthenticated).not.toHaveBeenCalled();expect(context.handleAuthError).not.toHaveBeenCalled();expect(screen.queryByTestId('location')).toBeNull();expect(screen.getByRole('button',{name:'Đăng xuất trên tất cả thiết bị'})).toBeTruthy();
  });
  it('ignores a late successful logout callback after leaving the account screen',async()=>{
    let resolve!:()=>void;vi.mocked(logout).mockReturnValue(new Promise(r=>{resolve=r;}));render(<Application/>);await confirm();fireEvent.click(screen.getByRole('link',{name:'Rời màn hình'}));expect(screen.getByTestId('location').textContent).toBe('/away');await act(async()=>{resolve();});expect(screen.getByTestId('location').textContent).toBe('/away');expect(context.markUnauthenticated).not.toHaveBeenCalled();
  });
});
