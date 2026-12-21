import {test,expect,type Page} from '@playwright/test';
import {auditAccessibility} from './helpers/accessibility';
async function login(page:Page,username='demo_admin'){
 expect(['localhost','127.0.0.1']).toContain(process.env.DB_HOST);expect(process.env.DB_NAME??'').toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
 for(const key of ['INVENTORY_ALERT_WORKER_ENABLED','PRICING_WORKER_ENABLED','HOLD_SWEEP_ENABLED','NOTIFICATION_WORKER_ENABLED'])expect(process.env[key]).not.toBe('true');
 expect((await(await page.request.get('/api/health/database')).json()).database.database).toBe(process.env.DB_NAME);
 expect((await page.request.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);
}
test('UC61 actual graph sources, exact role selection, local search and keyboard work at five widths without graph mutation',async({page})=>{
 test.setTimeout(90000);await login(page);const response=await page.request.get('/api/admin/rbac');expect(response.status()).toBe(200);const before=await response.json(),sales=before.roles.find((r:{code:string})=>r.code==='SALES_STAFF');expect(sales).toBeTruthy();
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('requestfailed',r=>errors.push(r.url()));page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`);});
 await page.goto('/account');await page.getByRole('link',{name:'Tra cứu vai trò và quyền'}).click();await expect(page.getByRole('heading',{name:'Vai trò và phân quyền',exact:true})).toBeVisible();
 await page.getByLabel('Vai trò',{exact:true}).selectOption(sales.id);await expect(page.getByLabel('Vai trò',{exact:true})).toHaveValue(sales.id);
 await page.getByLabel('Vai trò',{exact:true}).focus();await page.keyboard.press('Tab');await expect(page.getByLabel('Tìm quyền')).toBeFocused();await page.keyboard.type('Đăng xuất');await expect(page.getByLabel('Tìm quyền')).toHaveValue('Đăng xuất');
 const permissionCell=page.locator('td[data-label="Quyền"]').first();await expect(permissionCell.getByText('Đăng xuất',{exact:true})).toBeVisible();await expect(permissionCell).not.toContainText(/\bUC\d{2}\b/);await expect(page.locator('td[data-label="Nhóm / Thao tác"]').first()).toContainText('Xác thực & tài khoản');await expect(page.getByRole('cell',{name:'ACCOUNT_USER',exact:true})).toBeVisible();await expect(page.getByRole('cell',{name:'Không — kế thừa',exact:true})).toBeVisible();
 await page.getByLabel('Tìm quyền').fill('Bán hàng tại quầy');await expect(page.locator('td[data-label="Quyền"]').first().getByText('Bán hàng tại quầy (POS)',{exact:true})).toBeVisible();
 await page.getByLabel('Tìm quyền').fill('Đăng xuất');await page.getByLabel('Tìm quyền').blur();
 for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});await expect(page.locator('body')).toHaveJSProperty('scrollWidth',await page.locator('body').evaluate(e=>e.clientWidth));await auditAccessibility(page,width);await page.screenshot({path:`../test-results/rbac-review-${width}.png`,fullPage:true});}
 await page.getByRole('button',{name:'Xóa bộ lọc'}).click();await expect(page.getByLabel('Tìm quyền')).toHaveValue('');await page.getByRole('button',{name:'Tải lại phân quyền'}).click();await expect(page.getByRole('table')).toBeVisible();
 expect((await(await page.request.get('/api/admin/rbac')).json()).revision).toBe(before.revision);expect(errors).toEqual([]);
});
test('UC61 no matching permission and missing selected role are explicit at mobile width',async({page})=>{
 await login(page);await page.setViewportSize({width:390,height:1000});await page.goto('/management/rbac?q=NO_MATCHING_PERMISSION');await expect(page.getByText('Không có quyền phù hợp.',{exact:true})).toBeVisible();await auditAccessibility(page,390);
 await page.goto('/management/rbac?role=9223372036854775807');await expect(page.getByRole('alert')).toContainText('Không tìm thấy vai trò');await expect(page.getByRole('table')).toHaveCount(0);await page.getByRole('button',{name:'Xóa bộ lọc'}).click();await expect(page.getByRole('table')).toBeVisible();
});
test('UC61 invalid local filters and controlled transport failure recover through real reads',async({page})=>{
 await login(page);await page.goto('/management/rbac?authorized=true');await expect(page.getByRole('alert')).toContainText('Bộ lọc');await expect(page.getByRole('table')).toHaveCount(0);
 await page.route('**/api/admin/rbac',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Dịch vụ tạm thời chưa sẵn sàng.'})}));await page.getByRole('button',{name:'Xóa bộ lọc'}).click();await expect(page.getByRole('alert')).toContainText('Dịch vụ tạm thời');await page.unroute('**/api/admin/rbac');await page.getByRole('button',{name:'Tải lại phân quyền'}).click();await expect(page.getByRole('table')).toBeVisible();
});
test('UC61 real Manager cannot read graph through API or direct UI',async({page})=>{
 await login(page,'demo_manager');expect((await page.request.get('/api/admin/rbac')).status()).toBe(403);await page.goto('/account');await expect(page.getByRole('link',{name:'Tra cứu vai trò và quyền'})).toHaveCount(0);await page.goto('/management/rbac');await expect(page.getByRole('alert')).toContainText('Không có quyền truy cập trang này');await expect(page.getByRole('table')).toHaveCount(0);await auditAccessibility(page,1440);
});
