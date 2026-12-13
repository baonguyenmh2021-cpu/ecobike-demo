import {test,expect,type Page} from '@playwright/test';
import {Pool} from 'pg';
import {createRequire} from 'node:module';
import {auditAccessibility} from './helpers/accessibility';
const {revenueFixture}=createRequire(import.meta.url)('../../../backend/test/helpers/revenue-fixture.cjs');
async function guard(page:Page){const name=process.env.DB_NAME??'';expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['localhost','127.0.0.1']).toContain(process.env.DB_HOST);for(const key of ['INVENTORY_ALERT_WORKER_ENABLED','PRICING_WORKER_ENABLED','HOLD_SWEEP_ENABLED'])expect(process.env[key]).not.toBe('true');expect((await(await page.request.get('/api/health/database')).json()).database.database).toBe(name);return name;}
async function login(page:Page,actor='accountant'){await guard(page);expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_'+actor,password:'Demo@1234'}})).status()).toBe(200);}
test('UC44 real Accountant finance keeps COGS/sources/current balance and unknown expenses separate at five widths',async({page})=>{
 test.setTimeout(180000);const name=await guard(page),db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD}),errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('requestfailed',r=>errors.push(r.url()));page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`);});
 try{await login(page);const me=await(await page.request.get('/api/auth/me')).json(),f=await revenueFixture(db,me.user.id,{returnCost:'61.50'}),before=await f.before();
  await page.goto(`/management/finance-report?from=${f.from}&to=${f.to}&channel=ONLINE`);
  await expect(page.getByRole('heading',{name:'Báo cáo chưa đầy đủ',exact:true})).toBeVisible();
  const cost=page.getByRole('region',{name:'Tổng hợp giá vốn',exact:true});await expect(cost.getByRole('cell',{name:'123.00 VND',exact:true})).toBeVisible();await expect(cost.getByRole('cell',{name:'61.50 VND',exact:true})).toHaveCount(2);
  await expect(page.getByRole('region',{name:'Tổng hợp doanh thu tài chính'}).getByRole('cell',{name:'70.00 VND',exact:true})).toBeVisible();
  await expect(page.getByText(/CURRENT_BALANCE/)).toBeVisible();await expect(page.getByText('Chi phí vận hành: Chưa xác định. Kết quả hoạt động: Chưa xác định.')).toBeVisible();
  for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);await page.screenshot({path:`test-results/finance-report-qa-${width}.png`,fullPage:true});}
  await page.getByLabel('Kênh bán').selectOption('POS');await page.getByLabel('Kênh bán').focus();await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Xem tài chính'})).toBeFocused();await page.keyboard.press('Enter');
  const pos=page.getByRole('region',{name:'Tổng hợp doanh thu tài chính'}).getByRole('cell',{name:'190.00 VND',exact:true});await expect(pos).toHaveCount(2);await expect(pos.first()).toBeVisible();
  expect(await f.before()).toEqual(before);expect(errors).toEqual([]);
 }finally{await db.end();}
});
test('UC44 actual empty/invalid period and Manager denial never expose costs',async({page})=>{
 await guard(page);expect((await page.request.get('/api/reports/finance')).status()).toBe(401);await login(page);
 await page.goto('/management/finance-report?from=2026-02-30&to=2026-12-01');await expect(page.getByRole('alert')).toBeVisible();await auditAccessibility(page,1440);
 await page.getByLabel('Từ ngày').fill('2100-01-01');await page.getByLabel('Đến ngày (không gồm)').fill('2100-02-01');
 const [empty] = await Promise.all([
  page.waitForResponse(r=>{const url=new URL(r.url());return r.request().method()==='GET'&&url.pathname==='/api/reports/finance'&&url.searchParams.get('from')==='2100-01-01'&&url.searchParams.get('to')==='2100-02-01';}),
  page.getByRole('button',{name:'Xem tài chính'}).click(),
 ]);
 expect(empty.status()).toBe(200);
 await expect(page.getByText('Không có sự kiện giá vốn trong trang này.')).toBeVisible();await expect(page.getByText(/CURRENT_BALANCE/)).toBeVisible();await auditAccessibility(page,1440);
 await login(page,'manager');expect((await page.request.get('/api/reports/finance')).status()).toBe(403);await page.goto('/management/finance-report');await expect(page.getByRole('alert').getByRole('heading',{name:'Không có quyền truy cập trang này',exact:true})).toBeVisible();await expect(page.getByRole('table')).toHaveCount(0);await expect(page.getByRole('link',{name:'Tài chính nội bộ',exact:true})).toHaveCount(0);await auditAccessibility(page,1440);
});
