import {afterEach,it,expect,vi} from 'vitest';
import {render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {MemoryRouter,Routes,Route,Outlet} from 'react-router-dom';
import FinanceExport from '../../src/features/reporting/FinanceExport';
const mount=(permissions=['UC44','UC45'])=>render(<MemoryRouter><Routes><Route element={<Outlet context={{permissions,sessionScope:'FULL'}}/>}><Route path="/" element={<FinanceExport from="2026-11-01" to="2026-12-01" channel="ONLINE"/>}/></Route></Routes></MemoryRouter>);
afterEach(()=>vi.unstubAllGlobals());
it('shows download only with both read and export rights',()=>{mount(['UC44']);expect(screen.queryByRole('button',{name:'Tải Excel'})).toBeNull();});
it('pending generation disables both actions, avoids duplicate requests and aborts on leaving',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockReturnValue(new Promise(()=>{})));
 const view=mount();await userEvent.click(screen.getByRole('button',{name:'Tải Excel'}));
 for(const name of ['Tải Excel','Tải PDF'])expect((screen.getByRole('button',{name}) as HTMLButtonElement).disabled).toBe(true);
 await userEvent.click(screen.getByRole('button',{name:'Tải PDF'}));expect(fetch).toHaveBeenCalledOnce();
 const signal=vi.mocked(fetch).mock.calls[0][1]?.signal;view.unmount();expect(signal?.aborted).toBe(true);
});
it('downloads actual file with applied filters, disables duplicate clicks and revokes object URL',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('xlsx bytes',{headers:{'content-type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}})));
 const create=vi.fn().mockReturnValue('blob:test'),revoke=vi.fn();vi.stubGlobal('URL',Object.assign(URL,{createObjectURL:create,revokeObjectURL:revoke}));const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
 mount();await userEvent.click(screen.getByRole('button',{name:'Tải Excel'}));await screen.findByText(/Đã tải XLSX/);
 expect(fetch).toHaveBeenCalledWith('/api/reports/export?format=xlsx&from=2026-11-01&to=2026-12-01&channel=ONLINE',expect.objectContaining({credentials:'include'}));expect(create).toHaveBeenCalledOnce();expect(click).toHaveBeenCalledOnce();await waitFor(()=>expect(revoke).toHaveBeenCalledWith('blob:test'),{timeout:2000});click.mockRestore();
});
it('business errors and wrong MIME are visible without creating a download; retry remains available',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({message:'Hãy thu hẹp kỳ báo cáo.'}),{status:400,headers:{'content-type':'application/json'}})).mockResolvedValueOnce(new Response('{}',{headers:{'content-type':'application/json'}})));
 mount();await userEvent.click(screen.getByRole('button',{name:'Tải PDF'}));await screen.findByText('Hãy thu hẹp kỳ báo cáo.');await userEvent.click(screen.getByRole('button',{name:'Tải PDF'}));await screen.findByText('Định dạng file trả về không hợp lệ.');expect((screen.getByRole('button',{name:'Tải PDF'}) as HTMLButtonElement).disabled).toBe(false);
});
