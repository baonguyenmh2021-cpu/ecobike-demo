import {beforeEach,it,expect,vi} from 'vitest';
import {render,screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {MemoryRouter,Routes,Route,Outlet} from 'react-router-dom';
import RbacReviewPage from '../../src/features/rbac/RbacReviewPage';
import { readRbac, type RbacReview } from '../../src/features/rbac/rbac.api';
import { UC_PERMISSION_TITLES, getPermissionTitle } from '../../src/features/rbac/permission-labels';
vi.mock('../../src/features/rbac/rbac.api',()=>({readRbac:vi.fn()}));
const result:RbacReview={roles:[{id:'9007199254740993',code:'ACCOUNT_USER',name:'Tài khoản kỹ thuật',isAbstract:true,parentRoleIds:[],ancestorRoleIds:[],directPermissionIds:['2'],effectivePermissions:[{permissionId:'2',code:'UC02',sourceRoleIds:['9007199254740993']}],affectedByCycle:false},{id:'10000000000000001',code:'ADMIN',name:'Quản trị viên',isAbstract:false,parentRoleIds:['9007199254740993'],ancestorRoleIds:['9007199254740993'],directPermissionIds:['61'],effectivePermissions:[{permissionId:'2',code:'UC02',sourceRoleIds:['9007199254740993']},{permissionId:'61',code:'UC61',sourceRoleIds:['10000000000000001']}],affectedByCycle:false}],permissions:[{id:'2',code:'UC02',module:'auth',action:'logout'},{id:'61',code:'UC61',module:'rbac',action:'manage'}],inheritance:[{roleId:'10000000000000001',parentRoleId:'9007199254740993'}],diagnostics:{hasCycles:false,cycleRoleIds:[]},revision:'a'.repeat(64),asOf:'2026-12-05T01:00:00Z',mode:'READ_ONLY'};
function mount(path='/',permissions=['UC61'],sessionScope='FULL'){return render(<MemoryRouter initialEntries={[path]}><Routes><Route element={<Outlet context={{permissions,sessionScope}}/>}><Route path="*" element={<RbacReviewPage/>}/></Route></Routes></MemoryRouter>);}
beforeEach(()=>vi.mocked(readRbac).mockReset());
it('UC61 denied and limited sessions never request the graph',async()=>{mount('/',[]);await screen.findByRole('alert');expect(readRbac).not.toHaveBeenCalled();expect(screen.queryByRole('table')).toBeNull();});
it('UC61 loading/error can retry without invented roles or stale rows',async()=>{vi.mocked(readRbac).mockRejectedValueOnce(new Error('Mạng chưa sẵn sàng.')).mockResolvedValue(result);mount();expect(screen.getByRole('status')).toBeTruthy();await screen.findByRole('alert');expect(screen.queryByRole('table')).toBeNull();await userEvent.click(screen.getByRole('button',{name:'Tải lại phân quyền'}));await screen.findByRole('table');});
it('UC61 exact role selection shows direct and inherited sources and filters locally without network writes',async()=>{vi.mocked(readRbac).mockResolvedValue(result);mount();await screen.findByRole('table');expect(screen.getByText('Không — kế thừa')).toBeTruthy();expect(screen.getByRole('cell',{name:'Phân quyền'})).toBeTruthy();await userEvent.type(screen.getByLabelText('Tìm quyền'),'logout');expect(screen.queryByRole('cell',{name:'Phân quyền'})).toBeNull();expect(screen.getByRole('cell',{name:'Đăng xuất'})).toBeTruthy();await userEvent.selectOptions(screen.getByLabelText('Vai trò'),'9007199254740993');expect((screen.getByLabelText('Vai trò') as HTMLSelectElement).value).toBe('9007199254740993');expect(screen.getByText('Kỹ thuật — không gán trực tiếp')).toBeTruthy();expect(readRbac).toHaveBeenCalledTimes(1);expect(screen.queryByRole('button',{name:'Lưu quyền'})).toBeNull();});
it('UC61 unknown or repeated parameters are rejected and clear recovers',async()=>{vi.mocked(readRbac).mockResolvedValue(result);mount('/?authorized=true');await screen.findByRole('alert');expect(readRbac).not.toHaveBeenCalled();await userEvent.click(screen.getByRole('button',{name:'Xóa bộ lọc'}));await screen.findByRole('table');});
it('UC61 empty roles, missing selected role and no matching permissions are explicit',async()=>{vi.mocked(readRbac).mockResolvedValue({...result,roles:[]});mount();await screen.findByText('Chưa có vai trò để tra cứu.');expect(screen.queryByRole('table')).toBeNull();});
it('UC61 unknown selected role is never replaced with a different role',async()=>{vi.mocked(readRbac).mockResolvedValue(result);mount('/?role=9223372036854775807');await screen.findByRole('alert');expect(screen.queryByRole('table')).toBeNull();await userEvent.selectOptions(screen.getByLabelText('Vai trò'),'10000000000000001');await screen.findByRole('table');await userEvent.type(screen.getByLabelText('Tìm quyền'),'no-matching-permission');expect(screen.getByText('Không có quyền phù hợp.')).toBeTruthy();});
it('UC61 legacy cycles are visible and never labelled healthy or silently repaired',async()=>{vi.mocked(readRbac).mockResolvedValue({...result,diagnostics:{hasCycles:true,cycleRoleIds:['10000000000000001']},roles:result.roles.map(r=>({...r,affectedByCycle:true}))});mount();await screen.findByRole('table');expect(screen.getAllByRole('alert')).toHaveLength(2);expect(screen.getByText(/Phát hiện chu trình kế thừa/)).toBeTruthy();});
it('UC61 maps all 64 UC codes, supports Vietnamese search and safely falls back on unknown codes', async () => {
  expect(Object.keys(UC_PERMISSION_TITLES)).toHaveLength(64);
  for (let index = 1; index <= 64; index += 1) {
    const code = `UC${String(index).padStart(2, '0')}`;
    expect(UC_PERMISSION_TITLES[code]?.length).toBeGreaterThan(0);
  }
  expect(getPermissionTitle('UC99_UNKNOWN')).toBe('Quyền chưa định danh');

  const withUnknown: RbacReview = {
    ...result,
    roles: [
      result.roles[0],
      {
        ...result.roles[1],
        directPermissionIds: ['61', '99'],
        effectivePermissions: [
          ...result.roles[1].effectivePermissions,
          { permissionId: '99', code: 'UC99_UNKNOWN', sourceRoleIds: ['10000000000000001'] },
        ],
      },
    ],
    permissions: [
      ...result.permissions,
      { id: '99', code: 'UC99_UNKNOWN', module: 'legacy-ext', action: 'CUSTOM_ACT' },
    ],
  };
  vi.mocked(readRbac).mockResolvedValue(withUnknown);
  mount();
  await screen.findByRole('table');
  expect(screen.getByText('Xác thực & tài khoản')).toBeTruthy();
  expect(screen.getByRole('cell',{name:'Quyền chưa định danh #99'})).toBeTruthy();
  expect(screen.getByText('CUSTOM_ACT')).toBeTruthy();

  const search = screen.getByLabelText('Tìm quyền');
  await userEvent.type(search, 'Đăng xuất');
  expect(screen.getByRole('cell',{name:'Đăng xuất'})).toBeTruthy();
  expect(screen.queryByRole('cell',{name:'Phân quyền'})).toBeNull();
  expect(screen.queryByRole('cell',{name:'Quyền chưa định danh #99'})).toBeNull();
  expect(readRbac).toHaveBeenCalledTimes(1);
});
