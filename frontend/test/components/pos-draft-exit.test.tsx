import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {useState} from 'react';
import {createMemoryRouter,Link,Route,RouterProvider,Routes} from 'react-router-dom';
import PosDraftExitGuard from '../../src/features/orders/PosDraftExitGuard';

const show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
beforeAll(()=>{
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
  Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
});
afterAll(()=>{if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');});
let save:ReturnType<typeof vi.fn<()=>Promise<boolean>>>;
function Editor({pending=false}:{pending?:boolean}){
  const [dirty,setDirty]=useState(true),[next,setNext]=useState<(()=>void)|null>(null),[local,setLocal]=useState(0);
  return <><h1>Quầy kiểm thử</h1><Link to="/account">Tài khoản</Link><button onClick={()=>setDirty(false)}>Đánh dấu đã lưu</button><button onClick={()=>setNext(()=>()=>setLocal(n=>n+1))}>Đổi nháp</button><div data-testid="local">{local}</div>
    <PosDraftExitGuard dirty={dirty} pending={pending} onSave={async()=>{const ok=await save();if(ok)setDirty(false);return ok;}} localAction={next} onLocalDone={()=>setNext(null)}/></>;
}
function mount(pending=false){
  // Match the real data-router root + existing descendant Routes layout.
  const router=createMemoryRouter([{path:'*',element:<Routes><Route path="/pos" element={<Editor pending={pending}/>}/><Route path="/account" element={<h1>Tài khoản đích</h1>}/></Routes>}],{initialEntries:['/account','/pos'],initialIndex:1});
  render(<RouterProvider router={router}/>);return router;
}
describe('POS unsaved draft exits',()=>{
  beforeEach(()=>{save=vi.fn().mockResolvedValue(true);});
  it('blocks account navigation, focuses Stay and cancels without saving or losing the editor',async()=>{
    mount();fireEvent.click(screen.getByRole('link',{name:'Tài khoản'}));await screen.findByRole('dialog');const stay=screen.getByRole('button',{name:'Ở lại quầy'}),first=screen.getByRole('button',{name:'Lưu nháp và tiếp tục'});expect(document.activeElement).toBe(stay);
    fireEvent.keyDown(stay,{key:'Tab'});expect(document.activeElement).toBe(first);fireEvent.keyDown(first,{key:'Tab',shiftKey:true});expect(document.activeElement).toBe(stay);fireEvent.click(stay);
    await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());expect(screen.getByRole('heading',{name:'Quầy kiểm thử'})).toBeTruthy();expect(save).not.toHaveBeenCalled();
  });
  it('saves once before proceeding and ignores a duplicate save click while awaiting confirmation',async()=>{
    let resolve!:(value:boolean)=>void;save.mockReturnValue(new Promise(r=>{resolve=r;}));mount();fireEvent.click(screen.getByRole('link',{name:'Tài khoản'}));await screen.findByRole('dialog');
    const button=screen.getByRole('button',{name:'Lưu nháp và tiếp tục'});await act(async()=>{fireEvent.click(button);fireEvent.click(button);});expect(save).toHaveBeenCalledTimes(1);expect(screen.queryByRole('heading',{name:'Tài khoản đích'})).toBeNull();
    await act(async()=>{resolve(true);});await screen.findByRole('heading',{name:'Tài khoản đích'});
  });
  it('failed save keeps the blocked navigation and permits explicit retry or discard without fabricated success',async()=>{
    save.mockResolvedValueOnce(false).mockResolvedValueOnce(true);mount();fireEvent.click(screen.getByRole('link',{name:'Tài khoản'}));await screen.findByRole('dialog');await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Lưu nháp và tiếp tục'}));});
    expect(screen.getByRole('alert').textContent).toContain('Chưa xác nhận được nháp đã lưu');expect(screen.getByRole('heading',{name:'Quầy kiểm thử'})).toBeTruthy();await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Lưu nháp và tiếp tục'}));});await screen.findByRole('heading',{name:'Tài khoản đích'});expect(save).toHaveBeenCalledTimes(2);
  });
  it('discard follows the requested route without saving or deleting a stored draft',async()=>{
    mount();fireEvent.click(screen.getByRole('link',{name:'Tài khoản'}));await screen.findByRole('dialog');fireEvent.click(screen.getByRole('button',{name:'Bỏ phần chưa lưu'}));await screen.findByRole('heading',{name:'Tài khoản đích'});expect(save).not.toHaveBeenCalled();
  });
  it('blocks actual history navigation as well as links',async()=>{
    const router=mount();await act(async()=>{await router.navigate(-1);});await screen.findByRole('dialog');expect(router.state.location.pathname).toBe('/pos');fireEvent.click(screen.getByRole('button',{name:'Bỏ phần chưa lưu'}));await screen.findByRole('heading',{name:'Tài khoản đích'});expect(router.state.location.pathname).toBe('/account');
  });
  it('pending operations forbid save/discard; Stay remains available without another request',async()=>{
    mount(true);fireEvent.click(screen.getByRole('link',{name:'Tài khoản'}));await screen.findByRole('dialog');expect((screen.getByRole('button',{name:'Lưu nháp và tiếp tục'}) as HTMLButtonElement).disabled).toBe(true);expect((screen.getByRole('button',{name:'Bỏ phần chưa lưu'}) as HTMLButtonElement).disabled).toBe(true);fireEvent.click(screen.getByRole('button',{name:'Ở lại quầy'}));expect(save).not.toHaveBeenCalled();
  });
  it('registers a hard-navigation warning only while dirty and removes it after clean confirmation',async()=>{
    mount();const dirty=new Event('beforeunload',{cancelable:true});window.dispatchEvent(dirty);expect(dirty.defaultPrevented).toBe(true);fireEvent.click(screen.getByRole('button',{name:'Đánh dấu đã lưu'}));const clean=new Event('beforeunload',{cancelable:true});window.dispatchEvent(clean);expect(clean.defaultPrevented).toBe(false);fireEvent.click(screen.getByRole('link',{name:'Tài khoản'}));await screen.findByRole('heading',{name:'Tài khoản đích'});expect(save).not.toHaveBeenCalled();
  });
  it('protects switching/resetting drafts on the same route and performs only the explicitly chosen local action',async()=>{
    mount();fireEvent.click(screen.getByRole('button',{name:'Đổi nháp'}));await screen.findByRole('dialog');fireEvent.click(screen.getByRole('button',{name:'Ở lại quầy'}));expect(screen.getByTestId('local').textContent).toBe('0');
    fireEvent.click(screen.getByRole('button',{name:'Đổi nháp'}));await screen.findByRole('dialog');await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Lưu nháp và tiếp tục'}));});expect(screen.getByTestId('local').textContent).toBe('1');expect(save).toHaveBeenCalledTimes(1);expect(screen.getByRole('heading',{name:'Quầy kiểm thử'})).toBeTruthy();
  });
});
