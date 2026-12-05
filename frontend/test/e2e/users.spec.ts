import {test,expect,type Page,type BrowserContext} from '@playwright/test';
import {Pool} from 'pg';
import {createRequire} from 'node:module';
import {randomUUID,createHash} from 'node:crypto';
import {auditAccessibility} from './helpers/accessibility';
const {unlinkedStaff}=createRequire(import.meta.url)('../../../backend/test/helpers/employee-fixture.cjs');
const widths=[390,768,1024,1440,1920];
async function guard(page:Page){
 expect(process.env.DB_NAME??'').toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['localhost','127.0.0.1']).toContain(process.env.DB_HOST);
 for(const key of ['INVENTORY_ALERT_WORKER_ENABLED','PRICING_WORKER_ENABLED','HOLD_SWEEP_ENABLED','NOTIFICATION_WORKER_ENABLED'])expect(process.env[key]).not.toBe('true');
 expect((await(await page.request.get('/api/health/database')).json()).database.database).toBe(process.env.DB_NAME);
}
async function login(page:Page,actor='admin'){await guard(page);expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_'+actor,password:'Demo@1234'}})).status()).toBe(200);}
function pool(){return new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:process.env.DB_NAME,user:process.env.DB_USER,password:process.env.DB_PASSWORD});}
async function screenshots(page:Page,state:string){for(const width of widths){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);await page.screenshot({path:`test-results/users-${state}-qa-${width}.png`,fullPage:true});}}

test('UC46 to UC62 real offboarding locks all sessions; unlock requires fresh login and preserves employment at five widths',async({page,browser})=>{
 test.setTimeout(180000);await login(page);const db=pool(),contexts:BrowserContext[]=[],errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('requestfailed',r=>errors.push(r.url()));page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`);});
 try{
  const me=await(await page.request.get('/api/auth/me')).json(),target=await unlinkedStaff(db,me.user.id),code='T62-'+randomUUID();
  const manager=await browser.newContext({baseURL:process.env.ECOBIKE_E2E_BASE_URL}),customer=await browser.newContext({baseURL:process.env.ECOBIKE_E2E_BASE_URL});contexts.push(manager,customer);
  expect((await manager.request.post('/api/auth/login',{data:{identifier:'demo_manager',password:'Demo@1234'}})).status()).toBe(200);const m=await(await manager.request.get('/api/auth/me')).json();
  const created=await manager.request.post('/api/employees',{headers:{'x-csrf-token':m.csrfToken,'idempotency-key':randomUUID()},data:{userId:target.id,employeeCode:code,department:'Nghiệp vụ kiểm thử nghỉ việc',status:'ACTIVE'}});expect(created.status()).toBe(201);const employee=await created.json();
  expect((await manager.request.patch('/api/employees/'+employee.id,{headers:{'x-csrf-token':m.csrfToken,'idempotency-key':randomUUID()},data:{employeeCode:code,department:employee.department,status:'INACTIVE',expectedRevision:employee.revision,reason:'Manager confirms end of employment'}})).status()).toBe(200);
  expect((await customer.request.post('/api/auth/login',{data:{identifier:target.username,password:'Demo@1234'}})).status()).toBe(200);
  const security=async()=>createHash('sha256').update(JSON.stringify({u:(await db.query("SELECT to_jsonb(u)-'status' AS data FROM users u WHERE id=$1",[target.id])).rows,e:(await db.query('SELECT * FROM employees WHERE user_id=$1',[target.id])).rows})).digest('hex'),before=await security();
  await page.goto('/account');await page.getByRole('link',{name:'Quản lý trạng thái tài khoản',exact:true}).click();await expect(page.getByRole('heading',{name:'Danh sách tài khoản',exact:true})).toBeVisible();await page.getByLabel('Tìm tài khoản hoặc mã nhân viên').fill(code);await page.getByRole('button',{name:'Lọc tài khoản',exact:true}).click();await page.getByRole('link',{name:'Xem '+target.username,exact:true}).click();await expect(page.getByRole('button',{name:'Khóa và thu hồi phiên',exact:true})).toBeVisible();await screenshots(page,'active');
  const reason=page.getByLabel('Lý do thay đổi tài khoản');await reason.focus();await expect(reason).toBeFocused();await page.keyboard.type('Xac nhan nghi viec theo ho so');await page.keyboard.press('Tab');await expect(page.getByRole('checkbox')).toBeFocused();await page.keyboard.press('Space');await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Khóa và thu hồi phiên',exact:true})).toBeFocused();await page.keyboard.press('Enter');
  await expect(page.getByRole('button',{name:'Mở khóa tài khoản',exact:true})).toBeVisible();await expect(page.getByText('LOCKED',{exact:true})).toBeVisible();expect((await customer.request.get('/api/auth/me')).status()).toBe(401);expect(await security()).toBe(before);await screenshots(page,'locked');
  expect((await customer.request.post('/api/auth/login',{data:{identifier:target.username,password:'Demo@1234'}})).status()).toBe(401);
  await page.getByLabel('Lý do thay đổi tài khoản').fill('Cho phep dang nhap lai theo phe duyet');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Mở khóa tài khoản',exact:true}).click();await expect(page.getByRole('button',{name:'Khóa và thu hồi phiên',exact:true})).toBeVisible();expect((await customer.request.get('/api/auth/me')).status()).toBe(401);expect(await security()).toBe(before);
  expect((await customer.request.post('/api/auth/login',{data:{identifier:target.username,password:'Demo@1234'}})).status()).toBe(200);expect((await customer.request.get('/api/auth/me')).status()).toBe(200);
  await page.getByRole('link',{name:'Danh sách tài khoản',exact:true}).click();await page.getByLabel('Tìm tài khoản hoặc mã nhân viên').fill(code);await page.getByRole('button',{name:'Lọc tài khoản',exact:true}).click();await expect(page.getByRole('link',{name:'Xem '+target.username,exact:true})).toBeVisible();await screenshots(page,'list');expect(errors).toEqual([]);
 }finally{for(const c of contexts)await c.close();await db.end();}
});

test('UC62 stale version is rejected and explicit reload reads the committed lock',async({page})=>{
 await login(page);const db=pool();try{
  const me=await(await page.request.get('/api/auth/me')).json(),target=await unlinkedStaff(db,me.user.id);await page.goto('/management/users/'+target.id);await expect(page.getByRole('button',{name:'Khóa và thu hồi phiên'})).toBeVisible();
  const current=await(await page.request.get('/api/admin/users/'+target.id)).json();expect((await page.request.patch('/api/admin/users/'+target.id+'/status',{headers:{'x-csrf-token':me.csrfToken,'idempotency-key':randomUUID()},data:{status:'LOCKED',expectedRevision:current.revision,reason:'Independent committed decision before stale UI'}})).status()).toBe(200);
  await page.getByLabel('Lý do thay đổi tài khoản').fill('Stale draft must not overwrite');await page.getByRole('checkbox').check();const response=page.waitForResponse(r=>r.url().endsWith('/api/admin/users/'+target.id+'/status')&&r.request().method()==='PATCH');await page.getByRole('button',{name:'Khóa và thu hồi phiên'}).click();expect((await response).status()).toBe(409);await expect(page.getByRole('alert')).toContainText('đã thay đổi');await page.setViewportSize({width:1440,height:1000});await auditAccessibility(page,1440);await page.getByRole('button',{name:'Tải lại trạng thái'}).click();await expect(page.getByRole('button',{name:'Mở khóa tài khoản',exact:true})).toBeVisible();
 }finally{await db.end();}
});
test('UC62 empty state is accessible without inventing accounts',async({page})=>{await login(page);await page.setViewportSize({width:390,height:1000});await page.goto('/management/users?q=NO_MATCH_'+randomUUID());await expect(page.getByText('Không có tài khoản phù hợp.')).toBeVisible();await auditAccessibility(page,390);});
test('UC62 Admin self-lock is visibly protected without changing the account',async({page})=>{await login(page);const me=await(await page.request.get('/api/auth/me')).json();await page.setViewportSize({width:1440,height:1000});await page.goto('/management/users/'+me.user.id);await expect(page.getByRole('button',{name:'Khóa và thu hồi phiên',exact:true})).toBeDisabled();await expect(page.getByText('Không có chuyển trạng thái được phép cho tài khoản này.',{exact:false})).toBeVisible();await auditAccessibility(page,1440);expect((await page.request.get('/api/auth/me')).status()).toBe(200);});
test('UC62 invalid filter is explicit and read failure recovers against the real API',async({page})=>{
 await login(page);await page.setViewportSize({width:1440,height:1000});await page.goto('/management/users?page=0');await expect(page.getByRole('alert')).toBeVisible();await auditAccessibility(page,1440);
 await page.route('**/api/admin/users?**',r=>r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Lỗi tải tài khoản có kiểm soát.'})}));await page.goto('/management/users');await expect(page.getByRole('alert')).toContainText('Lỗi tải tài khoản');await page.unroute('**/api/admin/users?**');await page.getByRole('button',{name:'Tải lại tài khoản'}).click();await expect(page.getByRole('table')).toBeVisible();
});
test('UC62 Manager sees denial and cannot fetch account administration or submit status changes',async({page})=>{await login(page,'manager');expect((await page.request.get('/api/admin/users')).status()).toBe(403);await page.setViewportSize({width:1440,height:1000});await page.goto('/management/users');await expect(page.getByRole('alert')).toContainText('không có quyền');await expect(page.getByRole('table')).toHaveCount(0);await expect(page.getByRole('link',{name:'Tài khoản',exact:true})).toHaveCount(0);await auditAccessibility(page,1440);});
