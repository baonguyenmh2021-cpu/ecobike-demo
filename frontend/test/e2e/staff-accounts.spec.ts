import {test,expect,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {auditAccessibility} from './helpers/accessibility';
const require=createRequire(import.meta.url),{setup}=require('../../../backend/test/helpers/employee-fixture.cjs'),{notificationText}=require('../../../backend/dist/modules/auth/otp-crypto');
async function login(page:Page,username='demo_admin'){
 expect(['localhost','127.0.0.1']).toContain(process.env.DB_HOST);expect(process.env.DB_NAME??'').toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
 expect((await(await page.request.get('/api/health/database')).json()).database.database).toBe(process.env.DB_NAME);
 expect((await page.request.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);
}
test('UC60 real create, encrypted invitation, forced password change and real role session at five widths',async({page})=>{
 test.setTimeout(150000);const c=await setup(),errors:string[]=[];try{
  await login(page);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('requestfailed',r=>errors.push(r.url()));page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`);});
  await page.goto('/account');await page.getByRole('link',{name:'Tạo tài khoản nhân sự'}).click();await expect(page.getByLabel('Vai trò nhân viên')).toBeVisible();
  const opts=await(await page.request.get('/api/admin/staff-account-options')).json(),role=opts.roles.find((r:{code:string})=>r.code==='SALES_STAFF'),suffix=randomUUID().replaceAll('-',''),username='staff_'+suffix;
  await page.getByLabel('Tên đăng nhập').fill(username);await page.getByLabel('Email nhận thông tin đăng nhập').fill(suffix+'@example.test');await page.getByLabel('Vai trò nhân viên').selectOption(role.id);await page.getByLabel('Mã nhân viên').fill('NV-'+suffix);await page.getByLabel('Bộ phận',{exact:true}).fill('Sales');await page.getByLabel('Lý do cấp tài khoản').fill('Create operational sales employee for store');
  await page.getByLabel('Tên đăng nhập').focus();await page.keyboard.press('Tab');await expect(page.getByLabel('Email nhận thông tin đăng nhập')).toBeFocused();
  for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.locator('body').evaluate(e=>e.scrollWidth<=e.clientWidth)).toBe(true);await auditAccessibility(page,width);await page.screenshot({path:`../test-results/staff-create-${width}.png`,fullPage:true});}
  const created=page.waitForResponse(r=>r.url().endsWith('/api/admin/users')&&r.request().method()==='POST');await page.getByRole('button',{name:'Tạo nhân viên',exact:true}).click();const response=await created;expect(response.status()).toBe(201);const receipt=await response.json();await expect(page.getByRole('heading',{name:'Đã tạo tài khoản '+username})).toBeVisible();await expect(page.getByText(/chưa phải xác nhận email đã gửi thành công/)).toBeVisible();
  await page.setViewportSize({width:390,height:1000});await auditAccessibility(page,390);await page.screenshot({path:'../test-results/staff-created-390.png',fullPage:true});
  const n=(await c.db.query('SELECT body,status FROM notifications WHERE id=$1 AND user_id=$2',[receipt.invitationId,receipt.id])).rows[0];expect(n.status).toBe('PENDING');expect(n.body.startsWith('enc:v1:')).toBe(true);const secret=notificationText(n.body).split('\n')[1].split(': ')[1];expect((await page.content()).includes(secret)).toBe(false);
  await page.context().clearCookies();await page.goto('/login');await page.getByLabel('Tên tài khoản hoặc email').fill(username);await page.getByLabel('Mật khẩu',{exact:true}).fill(secret);await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page).toHaveURL(/change-password/);
  const limited=await(await page.request.get('/api/auth/me')).json();expect(limited.sessionScope).toBe('PASSWORD_CHANGE_ONLY');expect(limited.permissions).toEqual(['UC02','UC03']);
  await page.getByLabel('Mật khẩu hiện tại').fill(secret);await page.getByLabel('Mật khẩu mới',{exact:true}).fill('ChangedStaff!234');await page.getByLabel('Nhập lại mật khẩu mới').fill('ChangedStaff!234');await page.getByRole('button',{name:'Đổi mật khẩu',exact:true}).click();await expect(page).toHaveURL(/login/);
  await page.getByLabel('Tên tài khoản hoặc email').fill(username);await page.getByLabel('Mật khẩu',{exact:true}).fill('ChangedStaff!234');await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await expect(page).toHaveURL(/account/);const full=await(await page.request.get('/api/auth/me')).json();expect(full.sessionScope).toBe('FULL');expect(full.permissions).toContain('UC20');expect(errors).toEqual([]);
 }finally{await c.app.close();}
});
test('UC60 private read failure recovers and Manager cannot access creation',async({page})=>{
 await login(page);await page.route('**/api/admin/staff-account-options',r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Dịch vụ tạm thời chưa sẵn sàng.'})}));await page.goto('/management/users/new');await expect(page.getByRole('alert')).toContainText('Dịch vụ tạm thời');await page.unroute('**/api/admin/staff-account-options');await page.getByRole('button',{name:'Tải lại vai trò'}).click();await expect(page.getByLabel('Vai trò nhân viên')).toBeVisible();
 await login(page,'demo_manager');expect((await page.request.get('/api/admin/staff-account-options')).status()).toBe(403);await page.goto('/management/users/new');await expect(page.getByRole('alert')).toContainText('quyền UC60');await expect(page.getByRole('button',{name:'Tạo nhân viên',exact:true})).toHaveCount(0);await auditAccessibility(page,1440);
});
