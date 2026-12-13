import {expect,test,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {monitor,poolFor,seedIdentity} from './helpers/account-acceptance';
import {auditAccessibility} from './helpers/accessibility';
import type {Pool} from 'pg';

async function manager(page:Page,pool:Pool){
  const username=`srecover_${randomUUID().replaceAll('-','').slice(0,10)}`;
  await seedIdentity(pool,username,'demo_manager',{employee:true});
  expect((await page.request.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);
  return (await(await page.request.get('/api/auth/me')).json()).csrfToken as string;
}
async function newForm(page:Page,code:string){
  await page.goto('/management/suppliers',{waitUntil:'networkidle'});await page.getByRole('button',{name:'Thêm nhà cung cấp',exact:true}).click();
  await page.getByLabel('Mã nhà cung cấp',{exact:true}).fill(code);await page.getByLabel('Tên nhà cung cấp',{exact:true}).fill('Nhà cung cấp kiểm tra phục hồi');
}

for(const edit of [false,true])test(`UC47 ${edit?'edit':'create'} committed response loss replays original intent once without duplicating supplier/audit`,async({page})=>{
  test.setTimeout(120_000);const pool=await poolFor(page),watch=monitor(page),keys:string[]=[];const code=`REC-${randomUUID()}`;let id:string|undefined;
  try{
    const csrf=await manager(page,pool);
    if(edit){const r=await page.request.post('/api/suppliers',{headers:{'X-CSRF-Token':csrf,'Idempotency-Key':randomUUID()},data:{code,name:'Hồ sơ gốc kiểm thử',status:'ACTIVE'}});expect(r.status()).toBe(201);id=(await r.json()).id;await page.goto(`/management/suppliers/${id}`,{waitUntil:'networkidle'});await page.getByRole('button',{name:'Chỉnh sửa hồ sơ',exact:true}).click();await page.getByLabel('Tên nhà cung cấp',{exact:true}).fill('Tên mới chờ đối chiếu');await page.getByLabel('Lý do thay đổi').fill('Đối chiếu kết quả lưu bị mất phản hồi.');}
    else await newForm(page,code);
    const path=edit?`**/api/suppliers/${id}`:'**/api/suppliers',method=edit?'PATCH':'POST';
    let committed!:()=>void,failed!:(e:unknown)=>void,release!:()=>void;
    const done=new Promise<void>((r,j)=>{committed=r;failed=j;}),gate=new Promise<void>(r=>{release=r;});
    await page.route(path,async route=>{
      if(route.request().method()!==method)return route.continue();keys.push(route.request().headers()['idempotency-key']);
      try{const response=await route.fetch({maxRetries:0,maxRedirects:0});expect(response.status()).toBe(edit?200:201);id=(await response.json()).id;committed();await gate;}catch(e){failed(e);}finally{await route.abort('failed');}
    });
    await watch.step('abort',method,edit?/\/api\/suppliers\/\d+$/:/\/api\/suppliers$/,async()=>{
      try{await page.getByRole('button',{name:edit?'Lưu thay đổi':'Tạo nhà cung cấp',exact:true}).click();await done;const busy=page.getByRole('button',{name:'Đang lưu…',exact:true});await expect(busy).toBeDisabled();await busy.evaluate(b=>b.dispatchEvent(new MouseEvent('click',{bubbles:true})));}finally{release();}
      await expect(page.getByRole('alert')).toContainText('Chưa xác nhận được kết quả lưu');await page.waitForLoadState('networkidle');
    });await page.unroute(path);expect(keys).toHaveLength(1);await expect(page.getByLabel('Mã nhà cung cấp',{exact:true})).toBeDisabled();await expect(page.getByLabel('Tên nhà cung cấp',{exact:true})).toHaveValue(edit?'Tên mới chờ đối chiếu':'Nhà cung cấp kiểm tra phục hồi');
    const audits=async()=>(await pool.query("SELECT id,after_json FROM audit_logs WHERE action='SUPPLIER_OPERATION' AND entity_id=$1 ORDER BY id",[id])).rows;
    const before=await audits();expect(before).toHaveLength(edit?2:1);const supplier=(await pool.query('SELECT * FROM suppliers WHERE id=$1',[id])).rows[0];
    if(!edit)for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);if([390,1440].includes(width))await page.screenshot({path:`../test-results/supplier-uncertain-${width}.png`,fullPage:true});}
    page.on('request',r=>{if(r.method()===method&&new URL(r.url()).pathname===(edit?`/api/suppliers/${id}`:'/api/suppliers'))keys.push(r.headers()['idempotency-key']);});
    await page.getByRole('button',{name:'Thử lại thao tác đã gửi'}).click();await expect(page).toHaveURL(new RegExp(`/management/suppliers/${id}$`));if(edit)await expect(page.getByText('Đã lưu hồ sơ nhà cung cấp. Lịch sử và nghĩa vụ không tự thay đổi.')).toBeVisible();else await expect(page.getByRole('heading',{name:'Nhà cung cấp kiểm tra phục hồi',exact:true})).toBeVisible();await page.waitForLoadState('networkidle');
    expect(keys).toEqual([keys[0],keys[0]]);expect(await audits()).toEqual(before);expect((await pool.query('SELECT * FROM suppliers WHERE id=$1',[id])).rows[0]).toEqual(supplier);expect((await pool.query('SELECT count(*)::int n FROM suppliers WHERE code=$1',[code])).rows[0].n).toBe(1);expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});

test('UC47 late successful create does not navigate away from a newer management screen',async({page})=>{
  test.setTimeout(90_000);const pool=await poolFor(page),watch=monitor(page),code=`LATE-${randomUUID()}`;
  try{
    await manager(page,pool);await newForm(page,code);let committed!:()=>void,failed!:(e:unknown)=>void,release!:()=>void;const done=new Promise<void>((r,j)=>{committed=r;failed=j;}),gate=new Promise<void>(r=>{release=r;});
    await page.route('**/api/suppliers',async route=>{
      if(route.request().method()!=='POST')return route.continue();
      try{const response=await route.fetch({maxRetries:0,maxRedirects:0});expect(response.status()).toBe(201);committed();await gate;await route.fulfill({response});}catch(e){failed(e);await route.abort('failed');}
    });
    const response=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/suppliers');
    try{await page.getByRole('button',{name:'Tạo nhà cung cấp',exact:true}).click();await done;await page.getByRole('link',{name:'Báo cáo tồn kho',exact:true}).click();await expect(page).toHaveURL(/\/management\/inventory-report$/);}finally{release();}
    expect((await response).status()).toBe(201);await page.waitForLoadState('networkidle');await expect(page).toHaveURL(/\/management\/inventory-report$/);expect((await pool.query('SELECT count(*)::int n FROM suppliers WHERE code=$1',[code])).rows[0].n).toBe(1);expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});
