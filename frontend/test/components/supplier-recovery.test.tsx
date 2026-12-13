import {beforeEach,describe,expect,it,vi} from 'vitest';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SupplierForm from '../../src/features/suppliers/SupplierForm';
import {saveSupplier,type Supplier} from '../../src/features/suppliers/suppliers.api';
import {getSession,type AuthSession} from '../../src/features/auth/auth.api';
import {ApiRequestError} from '../../src/services/http-client';
vi.mock('../../src/features/auth/auth.api',()=>({getSession:vi.fn()}));
vi.mock('../../src/features/suppliers/suppliers.api',()=>({saveSupplier:vi.fn()}));
const session:AuthSession={user:{id:'1',username:'manager',roleId:'2'},sessionScope:'FULL',permissions:['UC47'],csrfToken:'test-csrf',expiresAt:'2027-01-01T00:00:00Z'};
const source:Supplier={id:'11',code:'NCC-11',name:'Nguồn ban đầu',status:'ACTIVE',revision:'r1'};
async function fill(){const user=userEvent.setup();await user.type(screen.getByLabelText('Mã nhà cung cấp'),'NCC-NEW');await user.type(screen.getByLabelText('Tên nhà cung cấp'),'Nhà cung cấp mới');return user;}
describe('UC47 source-bound write recovery',()=>{
  beforeEach(()=>{vi.resetAllMocks();vi.mocked(getSession).mockResolvedValue(session);});
  it.each([new TypeError('lost'),new ApiRequestError('busy',503)])('retains uncertain intent/key and prevents altered-input duplicate creation',async cause=>{
    vi.mocked(saveSupplier).mockRejectedValueOnce(cause).mockResolvedValueOnce({...source,code:'NCC-NEW'});const saved=vi.fn();render(<SupplierForm onSaved={saved}/>);const user=await fill();await user.click(screen.getByRole('button',{name:'Tạo nhà cung cấp'}));await screen.findByRole('alert');expect((screen.getByLabelText('Mã nhà cung cấp') as HTMLInputElement).disabled).toBe(true);expect((screen.getByLabelText('Tên nhà cung cấp') as HTMLInputElement).value).toBe('Nhà cung cấp mới');expect(saved).not.toHaveBeenCalled();await user.click(screen.getByRole('button',{name:'Thử lại thao tác đã gửi'}));await waitFor(()=>expect(saved).toHaveBeenCalledTimes(1));expect(saveSupplier).toHaveBeenCalledTimes(2);expect(vi.mocked(saveSupplier).mock.calls[0]).toEqual(vi.mocked(saveSupplier).mock.calls[1]);
  });
  it('preserves stale edits and blocks further writes until a new source revision remounts',async()=>{
    vi.mocked(saveSupplier).mockRejectedValue(new ApiRequestError('Nguồn đã đổi',409));const saved=vi.fn(),view=render(<SupplierForm supplier={source} onSaved={saved}/>),user=userEvent.setup();await user.type(screen.getByLabelText('Lý do thay đổi'),'Đối chiếu trước khi lưu');await user.click(screen.getByRole('button',{name:'Lưu thay đổi'}));await screen.findByRole('alert');expect((screen.getByRole('button',{name:'Lưu thay đổi'}) as HTMLButtonElement).disabled).toBe(true);expect((screen.getByLabelText('Lý do thay đổi') as HTMLTextAreaElement).value).toBe('Đối chiếu trước khi lưu');view.rerender(<SupplierForm supplier={{...source,revision:'r2',name:'Nguồn mới'}} onSaved={saved}/>);expect((screen.getByLabelText('Tên nhà cung cấp') as HTMLInputElement).value).toBe('Nguồn mới');expect((screen.getByRole('button',{name:'Lưu thay đổi'}) as HTMLButtonElement).disabled).toBe(false);
  });
  it('allows correcting a definite duplicate-create refusal with a different operation intent',async()=>{
    vi.mocked(saveSupplier).mockRejectedValue(new ApiRequestError('Mã trùng',409));render(<SupplierForm onSaved={vi.fn()}/>);const user=await fill();await user.click(screen.getByRole('button',{name:'Tạo nhà cung cấp'}));await screen.findByRole('alert');expect((screen.getByLabelText('Mã nhà cung cấp') as HTMLInputElement).disabled).toBe(false);await user.type(screen.getByLabelText('Mã nhà cung cấp'),'-2');await user.click(screen.getByRole('button',{name:'Tạo nhà cung cấp'}));await waitFor(()=>expect(saveSupplier).toHaveBeenCalledTimes(2));expect(vi.mocked(saveSupplier).mock.calls[0][3]).not.toBe(vi.mocked(saveSupplier).mock.calls[1][3]);
  });
  it('locks immediate repeated submits while session loading',async()=>{
    let resolve!:(s:AuthSession)=>void;vi.mocked(getSession).mockReturnValue(new Promise(r=>{resolve=r;}));vi.mocked(saveSupplier).mockResolvedValue(source);const saved=vi.fn();render(<SupplierForm supplier={source} onSaved={saved}/>);const form=screen.getByRole('button',{name:'Lưu thay đổi'}).closest('form')!;await act(async()=>{fireEvent.submit(form);fireEvent.submit(form);});expect(getSession).toHaveBeenCalledTimes(1);await act(async()=>{resolve(session);});expect(saveSupplier).toHaveBeenCalledTimes(1);expect(saved).toHaveBeenCalledTimes(1);
  });
  it('never starts a write after session loading finishes on an unmounted source',async()=>{
    let resolve!:(s:AuthSession)=>void;vi.mocked(getSession).mockReturnValue(new Promise(r=>{resolve=r;}));const saved=vi.fn(),view=render(<SupplierForm supplier={source} onSaved={saved}/>);fireEvent.submit(screen.getByRole('button',{name:'Lưu thay đổi'}).closest('form')!);view.unmount();await act(async()=>{resolve(session);});expect(saveSupplier).not.toHaveBeenCalled();expect(saved).not.toHaveBeenCalled();
  });
  it.each(['success','failure'] as const)('ignores late %s from source A after switching to source B',async outcome=>{
    let resolve!:(s:Supplier)=>void,reject!:(e:unknown)=>void;vi.mocked(saveSupplier).mockReturnValue(new Promise((r,j)=>{resolve=r;reject=j;}));const saved=vi.fn(),view=render(<SupplierForm supplier={source} onSaved={saved}/>);fireEvent.submit(screen.getByRole('button',{name:'Lưu thay đổi'}).closest('form')!);await waitFor(()=>expect(saveSupplier).toHaveBeenCalledTimes(1));view.rerender(<SupplierForm supplier={{...source,id:'12',code:'NCC-12',name:'Nguồn B'}} onSaved={saved}/>);await act(async()=>{if(outcome==='success')resolve(source);else reject(new TypeError('late'));});expect(saved).not.toHaveBeenCalled();expect((screen.getByLabelText('Mã nhà cung cấp') as HTMLInputElement).value).toBe('NCC-12');expect(screen.queryByRole('alert')).toBeNull();
  });
});
