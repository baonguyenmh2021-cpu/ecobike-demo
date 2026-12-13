import {expect,test,type Page,type BrowserContext} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {monitor,poolFor,seedIdentity} from './helpers/account-acceptance';
import {auditAccessibility} from './helpers/accessibility';

async function ownAccount(page:Page,pool:Pool,sibling:BrowserContext,staff=false){
  const username=`logout_${randomUUID().replaceAll('-','').slice(0,10)}`,id=await seedIdentity(pool,username,staff?'demo_sales':'demo_user',{employee:staff});
  for(const api of [page.request,sibling.request])expect((await api.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);
  if(staff){
    const optionsResponse=await page.request.get('/api/pos/options');expect(optionsResponse.status()).toBe(200);const options=await optionsResponse.json();expect(options.products.length).toBeGreaterThan(0);
    const me=await(await page.request.get('/api/auth/me')).json();expect((await page.request.post('/api/pos/drafts',{headers:{'X-CSRF-Token':me.csrfToken,'Idempotency-Key':randomUUID()},data:{customerId:null,items:[{productId:options.products[0].id,quantity:1}],promotionCode:null,manualDiscountAmount:null,note:'Nháp đã lưu trước khi kiểm tra mất phản hồi đăng xuất'}})).status()).toBe(201);
  }
  const source=async()=>({
    user:(await pool.query('SELECT status,role_id FROM users WHERE id=$1',[id])).rows[0],
    live:(await pool.query('SELECT count(*)::int AS n FROM auth_sessions WHERE user_id=$1 AND revoked_at IS NULL',[id])).rows[0].n,
    logouts:(await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE user_id=$1 AND action='LOGOUT_ALL'",[id])).rows[0].n,
    drafts:(await pool.query('SELECT d.id,d.version,d.status,d.payload FROM pos_drafts d JOIN employees e ON e.id=d.employee_id WHERE e.user_id=$1 ORDER BY d.id',[id])).rows,
  });
  await page.goto('/account',{waitUntil:'networkidle'});
  if(staff)await expect(page.getByRole('link',{name:'Vào khu vực làm việc',exact:true})).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button',{name:'Đăng xuất trên tất cả thiết bị',exact:true}).click();
  return {id,source,confirm:()=>page.getByRole('button',{name:'Xác nhận đăng xuất toàn bộ thiết bị',exact:true})};
}

for(const failure of ['503','csrf'] as const)test(`UC02 ${failure} leaves sessions and saved source intact until one explicit successful retry`,async({page,browser})=>{
  test.setTimeout(90_000);const pool=await poolFor(page),watch=monitor(page),sibling=await browser.newContext({baseURL:process.env.ECOBIKE_E2E_BASE_URL});
  try{
    const f=await ownAccount(page,pool,sibling),before=await f.source();expect(before.live).toBe(2);expect(before.logouts).toBe(0);
    const path='**/api/auth/logout';let count=0;page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/api/auth/logout'))count++;});
    await page.route(path,route=>failure==='503'?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Dịch vụ đang bận.'})}):route.continue({headers:{...route.request().headers(),'x-csrf-token':'invalid-test-csrf'}}));
    await watch.step(failure==='503'?503:403,'POST',/\/api\/auth\/logout$/,async()=>{await f.confirm().click();await expect(page.getByRole('alert')).toContainText(failure==='503'?'Chưa xác nhận được kết quả đăng xuất':'Tải lại trang để cập nhật phiên');await page.waitForLoadState('networkidle');});
    expect(count).toBe(1);expect(await f.source()).toEqual(before);expect((await sibling.request.get('/api/auth/me')).status()).toBe(200);await expect(page).toHaveURL(/\/account$/);await expect(f.confirm()).toBeEnabled();
    await page.unroute(path);const response=page.waitForResponse(r=>r.url().endsWith('/api/auth/logout')&&r.request().method()==='POST');await f.confirm().click();expect((await response).status()).toBe(204);await expect(page).toHaveURL(new URL('/',page.url()).href);await page.waitForLoadState('networkidle');
    const after=await f.source();expect(after).toEqual({...before,live:0,logouts:1});expect(count).toBe(2);expect((await sibling.request.get('/api/auth/me')).status()).toBe(401);expect(watch.errors).toEqual([]);
  }finally{await sibling.close();await pool.end();}
});

for(const staff of [false,true])test(`UC02 ${staff?'staff':'customer'} committed logout response loss is explained; explicit retry cleans UI without duplicate revocation or lost draft`,async({page,browser})=>{
  test.setTimeout(90_000);const pool=await poolFor(page),watch=monitor(page),sibling=await browser.newContext({baseURL:process.env.ECOBIKE_E2E_BASE_URL});
  try{
    const f=await ownAccount(page,pool,sibling,staff),before=await f.source();expect(before.live).toBe(2);if(staff)expect(before.drafts).toHaveLength(1);
    let release!:()=>void,committed!:()=>void,failed!:(e:unknown)=>void,count=0;
    const gate=new Promise<void>(r=>{release=r;}),done=new Promise<void>((resolve,reject)=>{committed=resolve;failed=reject;});const path='**/api/auth/logout';
    page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/api/auth/logout'))count++;});
    await page.route(path,async route=>{try{expect((await route.fetch({maxRetries:0,maxRedirects:0})).status()).toBe(204);committed();await gate;}catch(e){failed(e);}finally{await route.abort('failed');}});
    await watch.step('abort','POST',/\/api\/auth\/logout$/,async()=>{
      try{await f.confirm().click();await done;const busy=page.getByRole('button',{name:'Đang đăng xuất…',exact:true});await expect(busy).toBeDisabled();await busy.evaluate(button=>button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true})));}finally{release();}
      await expect(page.getByRole('alert')).toContainText('Chưa nhận được kết quả đăng xuất');await expect(page.getByRole('alert')).toContainText('Phiên có thể đã được thu hồi');await page.waitForLoadState('networkidle');
    });await page.unroute(path);expect(count).toBe(1);await expect(page).toHaveURL(/\/account$/);await expect(f.confirm()).toBeEnabled();
    const after=await f.source();expect(after).toEqual({...before,live:0,logouts:1});expect((await sibling.request.get('/api/auth/me')).status()).toBe(401);
    if(!staff)for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);await page.screenshot({path:`../test-results/logout-uncertain-${width}.png`,fullPage:true});
    }
    expect((await pool.query('SELECT bool_and(revoked_at>=created_at) AS valid FROM auth_sessions WHERE user_id=$1',[f.id])).rows[0].valid).toBe(true);
    const retried=page.waitForResponse(r=>r.url().endsWith('/api/auth/logout')&&r.request().method()==='POST');await f.confirm().click();expect((await retried).status()).toBe(204);await expect(page).toHaveURL(new URL(staff?'/login':'/',page.url()).href);await page.waitForLoadState('networkidle');
    expect(await f.source()).toEqual(after);expect(count).toBe(2);expect(watch.errors).toEqual([]);
  }finally{await sibling.close();await pool.end();}
});
