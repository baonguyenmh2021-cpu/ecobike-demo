import {beforeEach,it,expect,vi} from 'vitest';
import {render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {MemoryRouter,Routes,Route,Outlet} from 'react-router-dom';
import RbacChangesPage from '../../src/features/rbac/RbacChangesPage';
import {rbacRequests,rbacWrite,type RequestList,type RbacRequest} from '../../src/features/rbac/rbac-changes.api';
import {readRbac,type RbacReview} from '../../src/features/rbac/rbac.api';
vi.mock('../../src/features/rbac/rbac-changes.api',()=>({rbacRequests:vi.fn(),rbacWrite:vi.fn()}));
vi.mock('../../src/features/rbac/rbac.api',()=>({readRbac:vi.fn()}));
const revision='a'.repeat(64),roleId='10000000000000001';
const request:RbacRequest={id:'9007199254740993',roleId,requestedBy:'10',approverId:null,status:'SUBMITTED',reason:'Lý do gốc',version:1,createdAt:'2026-12-05T01:00:00Z',decidedAt:null,expiresAt:null,proofValid:true,sourceCurrent:true,expired:false,canDecide:false,canApply:false,package:{target:{id:roleId,code:'SALES_STAFF',name:'Bán hàng'},before:{permissionIds:['20'],parentRoleIds:['1']},permissionIds:['21'],parentRoleIds:['1'],sourceRevision:revision,reason:'Lý do gốc',permissionLabels:[{id:'20',code:'UC20',module:'orders',action:'manage'},{id:'21',code:'UC21',module:'pos',action:'create'}],parentLabels:[{id:'1',code:'ACCOUNT_USER',name:'Kỹ thuật'}]}};
const list:RequestList={rows:[request],total:1,page:1,pageSize:20,asOf:'2026-12-05T01:00:00Z',actorRole:'ADMIN'};
const graph:RbacReview={roles:[{id:roleId,code:'SALES_STAFF',name:'Bán hàng',isAbstract:false,parentRoleIds:['1'],ancestorRoleIds:['1'],directPermissionIds:['20'],effectivePermissions:[],affectedByCycle:false},{id:'1',code:'ACCOUNT_USER',name:'Kỹ thuật',isAbstract:true,parentRoleIds:[],ancestorRoleIds:[],directPermissionIds:[],effectivePermissions:[],affectedByCycle:false}],permissions:request.package!.permissionLabels,inheritance:[],revision,asOf:list.asOf,mode:'READ_ONLY',diagnostics:{hasCycles:false,cycleRoleIds:[]}};
function mount(path='/',permissions=['UC61']){return render(<MemoryRouter initialEntries={[path]}><Routes><Route element={<Outlet context={{sessionScope:'FULL',permissions,csrfToken:'csrf'}}/>}><Route path="*" element={<RbacChangesPage/>}/></Route></Routes></MemoryRouter>);}
beforeEach(()=>{vi.mocked(rbacRequests).mockReset().mockResolvedValue(list);vi.mocked(readRbac).mockReset().mockResolvedValue(graph);vi.mocked(rbacWrite).mockReset().mockResolvedValue({id:request.id,status:'SUBMITTED'});});
it('UC61 no permission never loads requests or graph',async()=>{mount('/',[]);await screen.findByRole('alert');expect(rbacRequests).not.toHaveBeenCalled();expect(readRbac).not.toHaveBeenCalled();});
it('UC61 Admin proposal binds exact role/revision, selected direct grants and parents without authority flags',async()=>{
 mount();await screen.findByLabelText('Vai trò cần đổi');const u=userEvent.setup();await u.selectOptions(screen.getByLabelText('Vai trò cần đổi'),roleId);
 expect(screen.getByRole('option',{name:/Xử lý đơn hàng online \(UC20\)/})).toBeTruthy();
 expect(screen.getByRole('option',{name:/Bán hàng tại quầy \(POS\) \(UC21\)/})).toBeTruthy();
 expect(screen.getByText(/Quyền trực tiếp đã chọn: Xử lý đơn hàng online \(UC20\)/)).toBeTruthy();
 await u.selectOptions(screen.getByLabelText('Quyền trực tiếp'),['21']);await u.deselectOptions(screen.getByLabelText('Quyền trực tiếp'),['20']);
 expect(screen.getByText(/Quyền trực tiếp đã chọn: Bán hàng tại quầy \(POS\) \(UC21\)/)).toBeTruthy();
 await u.type(screen.getByLabelText('Lý do đề xuất'),'Điều chỉnh nhiệm vụ hợp lệ');await u.click(screen.getByRole('button',{name:'Trình Owner duyệt'}));await waitFor(()=>expect(rbacWrite).toHaveBeenCalled());expect(vi.mocked(rbacWrite).mock.calls[0].slice(0,3)).toEqual(['/admin/rbac/requests',{roleId,expectedRevision:revision,permissionIds:['21'],parentRoleIds:['1'],reason:'Điều chỉnh nhiệm vụ hợp lệ'},'csrf']);expect(vi.mocked(rbacWrite).mock.calls[0][3]).toMatch(/^[a-f0-9-]{36}$/);
});
it('UC61 Owner sees frozen before/after and independent decision, never loads Admin configuration',async()=>{
 vi.mocked(rbacRequests).mockResolvedValue({...list,actorRole:'OWNER',rows:[{...request,canDecide:true}]});mount('/?request='+request.id);await screen.findByText('Quyền đề xuất');expect(screen.getByText('Xử lý đơn hàng online (UC20)')).toBeTruthy();expect(screen.getByText('Bán hàng tại quầy (POS) (UC21)')).toBeTruthy();expect(readRbac).not.toHaveBeenCalled();expect(screen.queryByLabelText('Vai trò cần đổi')).toBeNull();await userEvent.type(screen.getByLabelText('Lý do xử lý'),'Owner kiểm tra độc lập');await userEvent.click(screen.getByRole('button',{name:'Owner duyệt'}));await waitFor(()=>expect(rbacWrite).toHaveBeenCalledWith('/approvals/'+request.id+'/decision',{expectedVersion:1,expectedRevision:revision,decision:'APPROVED',reason:'Owner kiểm tra độc lập'},'csrf',expect.any(String)));
});
it('UC61 stale Owner request allows rejection while approval is disabled',async()=>{
 vi.mocked(rbacRequests).mockResolvedValue({...list,actorRole:'OWNER',rows:[{...request,canDecide:true,sourceCurrent:false}]});mount('/?request='+request.id);await screen.findByText('Quyền đề xuất');await userEvent.type(screen.getByLabelText('Lý do xử lý'),'Từ chối nguồn đã thay đổi');expect((screen.getByRole('button',{name:'Owner duyệt'}) as HTMLButtonElement).disabled).toBe(true);await userEvent.click(screen.getByRole('button',{name:'Từ chối'}));await waitFor(()=>expect(vi.mocked(rbacWrite).mock.calls[0][1]).toMatchObject({decision:'REJECTED',expectedRevision:revision}));
});
it('UC61 failed apply retry retains operation key and changed intent gets a different key',async()=>{
 vi.mocked(rbacRequests).mockResolvedValue({...list,rows:[{...request,status:'APPROVED',canApply:true}]});vi.mocked(rbacWrite).mockRejectedValue(new Error('Mạng tạm lỗi'));mount('/?request='+request.id);await screen.findByLabelText('Lý do xử lý');await userEvent.type(screen.getByLabelText('Lý do xử lý'),'Áp dụng đúng gói được duyệt');await userEvent.click(screen.getByRole('button',{name:'Áp dụng gói đã duyệt'}));await screen.findByText('Mạng tạm lỗi');await userEvent.click(screen.getByRole('button',{name:'Áp dụng gói đã duyệt'}));await waitFor(()=>expect(rbacWrite).toHaveBeenCalledTimes(2));expect(vi.mocked(rbacWrite).mock.calls[0][3]).toBe(vi.mocked(rbacWrite).mock.calls[1][3]);await userEvent.type(screen.getByLabelText('Lý do xử lý'),' khác');await userEvent.click(screen.getByRole('button',{name:'Áp dụng gói đã duyệt'}));await waitFor(()=>expect(rbacWrite).toHaveBeenCalledTimes(3));expect(vi.mocked(rbacWrite).mock.calls[2][3]).not.toBe(vi.mocked(rbacWrite).mock.calls[0][3]);
});
it('UC61 own session revocation shows fresh-login guidance and performs no authenticated reload',async()=>{
 vi.mocked(rbacRequests).mockResolvedValue({...list,rows:[{...request,status:'APPROVED',canApply:true}]});vi.mocked(rbacWrite).mockResolvedValue({id:request.id,status:'APPLIED',reauthenticationRequired:true});mount('/?request='+request.id);await screen.findByLabelText('Lý do xử lý');const initial=vi.mocked(rbacRequests).mock.calls.length;await userEvent.type(screen.getByLabelText('Lý do xử lý'),'Áp dụng gói đã duyệt độc lập');await userEvent.click(screen.getByRole('button',{name:'Áp dụng gói đã duyệt'}));await screen.findByRole('link',{name:'Đăng nhập lại'});expect(rbacRequests).toHaveBeenCalledTimes(initial);expect(screen.queryByRole('button',{name:'Áp dụng gói đã duyệt'})).toBeNull();
});
it('UC61 invalid URL is rejected and clearing reaches genuine empty state',async()=>{vi.mocked(rbacRequests).mockResolvedValue({...list,rows:[],total:0,actorRole:'OWNER'});mount('/?approved=true');await screen.findByRole('alert');expect(rbacRequests).not.toHaveBeenCalled();await userEvent.click(screen.getByRole('button',{name:'Xóa bộ lọc'}));await screen.findByText('Chưa có yêu cầu phân quyền.');});
it('UC61 malformed original proof exposes no package or decision/apply action',async()=>{vi.mocked(rbacRequests).mockResolvedValue({...list,actorRole:'OWNER',rows:[{...request,proofValid:false,package:null}]});mount('/?request='+request.id);await screen.findByRole('alert');expect(screen.queryByRole('button',{name:'Owner duyệt'})).toBeNull();expect(screen.queryByRole('button',{name:'Áp dụng gói đã duyệt'})).toBeNull();});
it('UC61 diff safely formats unknown permission codes alongside mapped UC codes', async () => {
  const customReq: RbacRequest = {
    ...request,
    package: {
      ...request.package!,
      before: { permissionIds: ['99'], parentRoleIds: [] },
      permissionIds: ['20'],
      permissionLabels: [
        ...request.package!.permissionLabels,
        { id: '99', code: 'UC99_LEGACY', module: 'custom', action: 'PATCH' },
      ],
    },
  };
  vi.mocked(rbacRequests).mockResolvedValue({ ...list, actorRole: 'OWNER', rows: [customReq] });
  mount('/?request=' + request.id);
  await screen.findByText('Quyền chưa định danh (UC99_LEGACY)');
  expect(screen.getByText('Xử lý đơn hàng online (UC20)')).toBeTruthy();
});
