import {test,expect,type Page} from '@playwright/test';
import {createRequire} from 'node:module';
import {randomUUID,createHash} from 'node:crypto';
import {auditAccessibility} from './helpers/accessibility';
const fingerprint=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const {setup}=createRequire(import.meta.url)('../../../backend/test/helpers/rbac-change-fixture.cjs');
async function login(page:Page,username='demo_admin'){
 expect(['localhost','127.0.0.1']).toContain(process.env.DB_HOST);expect(process.env.DB_NAME??'').toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
 for(const key of ['INVENTORY_ALERT_WORKER_ENABLED','PRICING_WORKER_ENABLED','HOLD_SWEEP_ENABLED','NOTIFICATION_WORKER_ENABLED'])expect(process.env[key]).not.toBe('true');
 expect((await(await page.request.get('/api/health/database')).json()).database.database).toBe(process.env.DB_NAME);
 expect((await page.request.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);
}
function errors(page:Page,result:string[]){page.on('pageerror',e=>result.push(e.message));page.on('console',m=>{if(m.type()==='error')result.push(m.text());});page.on('requestfailed',r=>result.push(r.url()));page.on('response',r=>{if(r.status()>=400)result.push(`${r.status()} ${r.url()}`);});}
async function widths(page:Page,prefix:string){for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.locator('body').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);await auditAccessibility(page,width);await page.screenshot({path:`../test-results/${prefix}-${width}.png`,fullPage:true});}}
test('UC61 real Admin proposal -> separate Owner decision -> Admin application revokes staff session with unchanged identity, at five widths',async({page,browser})=>{
 test.setTimeout(180000);const c=await setup(),ownerContext=await browser.newContext({baseURL:process.env.ECOBIKE_E2E_BASE_URL}),owner=await ownerContext.newPage(),failures:string[]=[];
 try{
  const before=fingerprint((await c.db.query('SELECT role_id,status,password_hash FROM users WHERE id=$1',[c.targetUser.id])).rows[0]),config=await c.config(),permission=config.permissions.find((p:{code:string})=>p.code==='UC21');
  await login(page,c.adminUser.username);errors(page,failures);await page.goto('/account');await page.getByRole('link',{name:'Đề xuất, duyệt và áp dụng quyền'}).click();await page.getByLabel('Vai trò cần đổi',{exact:true}).selectOption(c.role.id);await page.getByLabel('Quyền trực tiếp',{exact:true}).selectOption([permission.id]);await page.getByLabel('Lý do đề xuất',{exact:true}).fill('Điều chỉnh nhiệm vụ với Owner kiểm tra độc lập');
  await page.getByLabel('Vai trò cần đổi',{exact:true}).focus();await page.keyboard.press('Tab');await expect(page.getByLabel('Cha kế thừa',{exact:true})).toBeFocused();await widths(page,'rbac-proposal');await page.getByRole('button',{name:'Trình Owner duyệt'}).click();await expect(page.getByRole('status')).toContainText('Chờ Owner duyệt');const id=new URL(page.url()).searchParams.get('request');expect(id).toMatch(/^[1-9]\d*$/);
  await login(owner,'demo_owner');errors(owner,failures);await owner.goto('/management/rbac-changes?request='+id);await expect(owner.getByRole('heading',{name:'Yêu cầu #'+id,exact:true})).toBeVisible();await expect(owner.getByLabel('Vai trò cần đổi',{exact:true})).toHaveCount(0);await expect(owner.getByText('Quyền trước',{exact:true})).toBeVisible();await widths(owner,'rbac-owner');await owner.getByLabel('Lý do xử lý',{exact:true}).fill('Owner xác minh nhiệm vụ và quyền, duyệt độc lập');await owner.getByRole('button',{name:'Owner duyệt',exact:true}).click();await expect(owner.getByRole('status')).toContainText('Chờ Admin áp dụng');
  await page.getByRole('button',{name:'Tải lại yêu cầu'}).click();await expect(page.getByRole('button',{name:'Áp dụng gói đã duyệt'})).toBeVisible();await page.getByLabel('Lý do xử lý',{exact:true}).fill('Admin áp dụng đúng gói Owner đã duyệt');await page.getByRole('button',{name:'Áp dụng gói đã duyệt'}).click();await expect(page.getByRole('status')).toContainText('Đã áp dụng');await expect(page.getByRole('button',{name:'Áp dụng gói đã duyệt'})).toHaveCount(0);
  expect((await fetch(c.base+'/auth/me',{headers:{cookie:c.target.cookie}})).status).toBe(401);const next=await c.login(c.targetUser);expect(next.permissions).toContain('UC21');expect(next.permissions).not.toContain('UC20');expect(fingerprint((await c.db.query('SELECT role_id,status,password_hash FROM users WHERE id=$1',[c.targetUser.id])).rows[0])).toBe(before);expect(failures).toEqual([]);
 }finally{await ownerContext.close();await c.finish();}
});
test('UC61 stale original source blocks approval but independent Owner can reject through UI',async({page})=>{
 const c=await setup();try{const p=await c.submit();await c.fixtureWrite((client:{query:Function})=>client.query('INSERT INTO roles(code,name) VALUES($1,$1)',['R61_'+randomUUID().replaceAll('-','')]));await login(page,'demo_owner');await page.goto('/management/rbac-changes?request='+p.id);await expect(page.getByRole('alert')).toContainText('Nguồn đã thay đổi');await page.getByLabel('Lý do xử lý',{exact:true}).fill('Từ chối nguồn cũ để Admin đối soát và trình lại');await expect(page.getByRole('button',{name:'Owner duyệt',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Từ chối',exact:true}).click();await expect(page.getByRole('status')).toContainText('Đã từ chối');expect((await c.db.query('SELECT status FROM approval_requests WHERE id=$1',[p.id])).rows[0].status).toBe('REJECTED');await auditAccessibility(page,1440);
 }finally{await c.finish();}
});
test('UC61 invalid filter, controlled transport failure and explicit retry do not invent requests',async({page})=>{
 await login(page);await page.goto('/management/rbac-changes?approved=true');await expect(page.getByRole('alert')).toContainText('Bộ lọc');await page.route('**/api/admin/rbac/requests?*',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Không tải được yêu cầu thử lỗi mạng.'})}));await page.getByRole('button',{name:'Xóa bộ lọc'}).click();await expect(page.getByRole('alert')).toContainText('Không tải được yêu cầu');await page.unroute('**/api/admin/rbac/requests?*');await page.getByRole('button',{name:'Tải lại yêu cầu'}).click();await expect(page.getByRole('heading',{name:'Đề xuất cấu hình vai trò'})).toBeVisible();
});
test('UC61 real Manager cannot enter the workflow through API or UI',async({page})=>{
 await login(page,'demo_manager');expect((await page.request.get('/api/admin/rbac/requests')).status()).toBe(403);await page.goto('/management/rbac-changes');await expect(page.getByRole('alert')).toContainText('chưa có quyền UC61');await expect(page.getByRole('button',{name:'Trình Owner duyệt'})).toHaveCount(0);await auditAccessibility(page,1440);
});
