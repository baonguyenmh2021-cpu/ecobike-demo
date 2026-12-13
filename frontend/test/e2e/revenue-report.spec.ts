import {test,expect,type Page} from '@playwright/test';
import {Pool} from 'pg';
import {createRequire} from 'node:module';
import {auditAccessibility} from './helpers/accessibility';
const {revenueFixture}=createRequire(import.meta.url)('../../../backend/test/helpers/revenue-fixture.cjs');
async function guard(page:Page){
 const name=process.env.DB_NAME??'';expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['localhost','127.0.0.1']).toContain(process.env.DB_HOST);
 for(const key of ['INVENTORY_ALERT_WORKER_ENABLED','PRICING_WORKER_ENABLED','HOLD_SWEEP_ENABLED'])expect(process.env[key]).not.toBe('true');
 expect((await(await page.request.get('/api/health/database')).json()).database.database).toBe(name);return name;
}
async function login(page:Page,actor='manager'){await guard(page);expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_'+actor,password:'Demo@1234'}})).status()).toBe(200);}
test('UC52 real Manager revenue/returns/cash, responsive tables, keyboard and private read-only source',async({page})=>{
 test.setTimeout(180000);const name=await guard(page),db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('requestfailed',r=>errors.push(r.url()));page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`);});
 try{
  await login(page);const me=await(await page.request.get('/api/auth/me')).json();const f=await revenueFixture(db,me.user.id),before=await f.before();
  await page.goto(`/management/revenue-report?from=${f.from}&to=${f.to}&channel=ONLINE`);
  await expect(page.getByRole('cell',{name:'70.00 VND',exact:true})).toBeVisible();await expect(page.getByRole('cell',{name:'106.00 VND / 22.00 VND',exact:true})).toBeVisible();
  await expect(page.getByText('2 đơn phát sinh / 1 đơn giao')).toBeVisible();
  for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);await page.screenshot({path:`test-results/revenue-report-qa-${width}.png`,fullPage:true});}
  await page.getByLabel('Kênh bán').selectOption('POS');await page.getByLabel('Kênh bán').focus();await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'Xem doanh thu'})).toBeFocused();await page.keyboard.press('Enter');
  await expect(page.getByRole('region',{name:'Tổng hợp doanh thu',exact:true}).getByRole('cell',{name:'190.00 VND',exact:true})).toHaveCount(2);expect(new URL(page.url()).searchParams.get('channel')).toBe('POS');
  expect(await f.before()).toEqual(before);expect(errors).toEqual([]);
 }finally{await db.end();}
});
test('UC52 invalid period, empty scope and warehouse denial are real API states',async({page})=>{
 await guard(page);expect((await page.request.get('/api/reports/revenue')).status()).toBe(401);await login(page);
 await page.goto('/management/revenue-report?from=2026-02-30&to=2026-12-01');await expect(page.getByRole('alert')).toBeVisible();await auditAccessibility(page,1440);
 await page.getByLabel('Từ ngày').fill('2100-01-01');await page.getByLabel('Đến ngày (không gồm)').fill('2100-02-01');await page.getByRole('button',{name:'Xem doanh thu'}).click();await expect(page.getByText('Không có sự kiện phù hợp trong kỳ.')).toBeVisible();await auditAccessibility(page,1440);
 await login(page,'warehouse');expect((await page.request.get('/api/reports/revenue')).status()).toBe(403);await page.goto('/management/revenue-report');await expect(page.getByRole('alert').getByRole('heading',{name:'Không có quyền truy cập trang này',exact:true})).toBeVisible();await expect(page.getByRole('table')).toHaveCount(0);await auditAccessibility(page,1440);
});
