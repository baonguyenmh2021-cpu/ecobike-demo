import {expect,test,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {monitor,poolFor,seedIdentity} from './helpers/account-acceptance';
import {auditAccessibility} from './helpers/accessibility';
async function fixture(page:Page,pool:Pool){
 const suffix=randomUUID().slice(0,8),username=`cartliveui_${suffix}`,user=await seedIdentity(pool,username),other=`cartotherui_${suffix}`;
 await seedIdentity(pool,other);expect((await pool.query('SELECT current_database() name')).rows[0].name).toBe(process.env.DB_NAME);
 const sku=`CLUI-${suffix}`,product=(await pool.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) SELECT $1,'Phụ kiện đối chiếu giỏ','ACCESSORY',id,100,'ACTIVE' FROM product_categories ORDER BY id LIMIT 1 RETURNING id",[sku])).rows[0].id;
 await pool.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,average_unit_cost) VALUES($1,10,0,0,50)',[product]);
 await pool.query("INSERT INTO stock_movements(product_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,actor_id) VALUES($1,'PURCHASE_RECEIPT',10,50,'TEST_FIXTURE',$1,$2,$3)",[product,`clui-open:${randomUUID()}`,user]);
 const login=async(name:string)=>{expect((await page.request.post('/api/auth/login',{data:{identifier:name,password:'Demo@1234'}})).status()).toBe(200);return(await(await page.request.get('/api/auth/me')).json()).csrfToken as string;};
 const csrf=await login(username);expect((await page.request.post('/api/carts/items',{headers:{'X-CSRF-Token':csrf},data:{sku,quantity:2}})).status()).toBe(201);
 const stock=async()=>(await pool.query('SELECT * FROM inventories WHERE product_id=$1',[product])).rows;
 return{sku,product,username,other,csrf,login,stock};
}
test('UC10 real uncertain cart update reloads authoritative quantities without duplicate overwrite or premature checkout',async({page})=>{
 const pool=await poolFor(page),watch=monitor(page);
 try{const f=await fixture(page,pool),before=await f.stock();await page.goto('/cart',{waitUntil:'networkidle'});
  for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});await auditAccessibility(page,width);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);}
  await page.getByLabel('Số lượng',{exact:true}).fill('4');await expect(page.getByRole('link',{name:'Tiếp tục đặt hàng'})).toHaveCount(0);await expect(page.getByText(/Có số lượng chưa lưu/)).toBeVisible();
  let writes=0;await page.route('**/api/carts/items/*',async route=>{if(route.request().method()==='PATCH'){writes++;const r=await route.fetch();expect(r.status()).toBe(200);await route.abort('failed');}else await route.continue();});
  await watch.step('abort','PATCH',/\/api\/carts\/items\/[^/]+$/,async()=>{await page.getByRole('button',{name:'Cập nhật',exact:true}).click();await expect(page.getByText(/Chưa thể tiếp tục/)).toBeVisible();});
  await expect(page.getByLabel('Số lượng',{exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Cập nhật',exact:true})).toBeDisabled();await expect(page.getByRole('link',{name:'Tiếp tục đặt hàng'})).toHaveCount(0);
  for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});await auditAccessibility(page,width);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);if(width===390||width===1440)await page.screenshot({path:`../test-results/cart-session-boundaries-uncertain-${width}.png`,fullPage:true});}
  expect((await page.request.patch(`/api/carts/items/${f.sku}`,{headers:{'X-CSRF-Token':f.csrf},data:{quantity:6}})).status()).toBe(200);
  const reload=page.getByRole('button',{name:'Tải lại giỏ để đối chiếu'});await reload.focus();await expect(reload).toBeFocused();await page.keyboard.press('Enter');await expect(page.getByLabel('Số lượng',{exact:true})).toHaveValue('6');await expect(page.getByRole('link',{name:'Tiếp tục đặt hàng'})).toBeVisible();expect(writes).toBe(1);expect(await f.stock()).toEqual(before);await page.waitForLoadState('networkidle');expect(watch.errors).toEqual([]);
 }finally{await pool.end();}
});
test('UC10 real logout and account switch detach the previous account committed cart response',async({page})=>{
 const pool=await poolFor(page),watch=monitor(page);let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});
 try{const f=await fixture(page,pool),before=await f.stock();await page.goto('/cart',{waitUntil:'networkidle'});let committed!:()=>void;const saved=new Promise<void>(r=>{committed=r;});
  await page.route('**/api/carts/items/*',async route=>{if(route.request().method()==='PATCH'){const response=await route.fetch();expect(response.status()).toBe(200);committed();await gate;await route.fulfill({response});}else await route.continue();});
  await page.getByLabel('Số lượng',{exact:true}).fill('4');await page.getByRole('button',{name:'Cập nhật',exact:true}).click();await saved;
  await page.getByRole('link',{name:`Tài khoản · ${f.username}`}).click();await page.getByRole('button',{name:'Đăng xuất trên tất cả thiết bị',exact:true}).click();const out=page.waitForResponse(r=>r.url().endsWith('/api/auth/logout')&&r.request().method()==='POST');await page.getByRole('button',{name:'Xác nhận đăng xuất toàn bộ thiết bị',exact:true}).click();expect((await out).status()).toBe(204);
  await watch.step(401,'GET',/\/api\/auth\/me$/,async()=>{const probe=page.waitForResponse(r=>r.url().endsWith('/api/auth/me')&&r.status()===401),consoleProbe=page.waitForEvent('console',{predicate:m=>m.type()==='error'&&m.location().url.endsWith('/api/auth/me')&&m.text().includes('status of 401')});  await page.getByRole('link',{name:'Tài khoản · Đăng nhập',exact:true}).click();expect((await probe).status()).toBe(401);expect((await consoleProbe).location().url).toMatch(/\/api\/auth\/me$/);});await page.getByLabel('Tên tài khoản hoặc email',{exact:true}).fill(f.other);await page.getByLabel('Mật khẩu',{exact:true}).fill('Demo@1234');const signed=page.waitForResponse(r=>r.url().endsWith('/api/auth/login')&&r.request().method()==='POST'),live=page.waitForResponse(r=>r.url().endsWith('/api/auth/me')&&r.status()===200);await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();expect((await signed).status()).toBe(200);expect((await live).status()).toBe(200);await page.getByRole('navigation',{name:'Điều hướng cửa hàng'}).getByRole('link',{name:'Giỏ hàng',exact:true}).click();
  await expect(page.getByRole('link',{name:`Tài khoản · ${f.other}`})).toBeVisible();await expect(page.getByRole('heading',{name:'Giỏ hàng đang trống'})).toBeVisible();release();await page.waitForLoadState('networkidle');await expect(page.getByText('Phụ kiện đối chiếu giỏ',{exact:true})).toHaveCount(0);await expect(page.getByText('Đã cập nhật số lượng.',{exact:true})).toHaveCount(0);expect(await f.stock()).toEqual(before);expect(watch.errors).toEqual([]);
 }finally{release();await pool.end();}
});
