import {test,expect} from '@playwright/test';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import {Pool} from 'pg';
import {auditAccessibility} from './helpers/accessibility';
import {monitor} from './helpers/account-acceptance';

const require=createRequire(import.meta.url);
const {canonicalData,run,guard}=require('../../../scripts/extend-neon-demo-catalogue.cjs');
type DemoProduct={sku:string;name:string;listPrice:string;openingQty:number;media:{images:{path:string;isPrimary:boolean}[]}};
const dataset=canonicalData() as {products:DemoProduct[]};
const namespace=randomBytes(6).toString('hex');
const db=process.env.DB_NAME??'';
const config={host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:db,user:process.env.DB_USER,password:process.env.DB_PASSWORD};
let pool:Pool;let ids:string[]=[];
test.beforeAll(async({request})=>{
 expect(db).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['localhost','127.0.0.1']).toContain(config.host);
 expect((await(await request.get('/api/health/database')).json()).database.database).toBe(db);
 pool=new Pool(config);const c=await pool.connect();
 try{
  await guard(c,db);
  await c.query(`INSERT INTO warranty_policies(version_code,vehicle_months,battery_months,motor_months,terms,effective_at,approved_by)
   SELECT $1,12,6,12,'ISOLATED BROWSER FIXTURE',now()-interval '1 day',id FROM users WHERE username='demo_owner'`,[namespace+'_DEMO-V1']);
 }finally{c.release()}
 const imported=await run(config,db,dataset,{testNamespace:namespace});ids=imported.products.map((p:{id:string})=>p.id);
});
test.afterAll(async()=>{
 if(!pool)return;const c=await pool.connect();
 try{await guard(c,db);if(ids.length)await c.query("UPDATE products SET status='INACTIVE',version=version+1 WHERE id=ANY($1::bigint[])",[ids]);}
 finally{c.release();await pool.end()}
});
async function responsive(page:import('@playwright/test').Page,label:string){
 for(const width of [390,768,1024,1440,1920]){
  await page.setViewportSize({width,height:1000});await auditAccessibility(page,width);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  for(const image of await page.locator('.product-art img,.detail-art img,.home-product-art img').all()){
   expect(await image.evaluate(el=>{const box=el.getBoundingClientRect(),parent=el.parentElement!.getBoundingClientRect();
    return box.top>=parent.top-1&&box.left>=parent.left-1&&box.right<=parent.right+1&&box.bottom<=parent.bottom+1&&getComputedStyle(el).objectFit==='contain';})).toBe(true);
  }
  if(width===390||width===1440)await page.screenshot({path:`../test-results/catalogue-${label}-${width}.png`,fullPage:true});
 }
}
async function decoded(page:import('@playwright/test').Page,selector:string){
 const image=page.locator(selector);await expect(image).toBeVisible();
 await expect.poll(()=>image.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth>=500)).toBe(true);
}

test('12 photographed demo SKUs render real published bytes in home/list/detail and all gallery controls',async({page})=>{
 test.setTimeout(240000);const watch=monitor(page);
 await page.goto('/',{waitUntil:'networkidle'});await decoded(page,'.home-product-art img >> nth=0');
 await responsive(page,'home');
 await page.goto(`/products?q=${namespace}`,{waitUntil:'networkidle'});
 await expect(page.locator('.product-card')).toHaveCount(12);
 for(const image of await page.locator('.product-card img').all()){
  expect(await image.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth>=500)).toBe(true);
 }
 await responsive(page,'listing');
 for(const p of dataset.products){
  await page.goto(`/products/${namespace}_${p.sku}`,{waitUntil:'networkidle'});
  await expect(page.getByRole('heading',{level:1})).toHaveText(p.name);
  await expect(page.locator('.detail-price')).toHaveText(new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(Number(p.listPrice)));
  for(let i=0;i<p.media.images.length;i++){
   if(p.media.images.length>1){const button=page.getByRole('button',{name:`Xem ảnh ${i+1}`,exact:true});await button.focus();await page.keyboard.press('Enter');}
   await decoded(page,'.detail-art img');await expect(page.locator('.detail-art img')).toHaveAttribute('src',p.media.images[i].path);
  }
  if(['XD001','XE002','PK004'].includes(p.sku))await responsive(page,p.sku.toLowerCase());
  const raw=await(await page.request.get(`/api/products/${namespace}_${p.sku}`)).text();
  expect(raw).not.toMatch(/unitCost|actual_cost|cost_price|storage_key|reference:/);
 }
 await page.reload({waitUntil:'networkidle'});await decoded(page,'.detail-art img');
 expect(watch.errors).toEqual([]);
});

for(const sku of ['XD001','PK001'])test(`published ${sku} image persists through guest cart, quote and one unpaid held checkout`,async({page})=>{
 test.setTimeout(180000);const watch=monitor(page);
 const p=dataset.products.find(p=>p.sku===sku)!;const target=namespace+'_'+sku;
 const product=(await pool.query('SELECT id::text FROM products WHERE sku=$1',[target])).rows[0].id;
 const before=(await pool.query('SELECT quantity_on_hand,reserved_quantity,average_unit_cost::text FROM inventories WHERE product_id=$1',[product])).rows[0];
 await page.goto(`/products/${target}`,{waitUntil:'networkidle'});
 await page.getByRole('button',{name:'Thêm vào giỏ'}).click();
 await expect(page.getByRole('status')).toContainText('Đã thêm vào giỏ');
 await page.getByRole('link',{name:'Xem giỏ hàng'}).click();
 await decoded(page,'.cart-items img');
 const cart=await page.request.get('/api/carts');expect(cart.ok()).toBe(true);
 expect(cart.headers()['cache-control']).toContain('no-store');expect(await cart.text()).not.toMatch(/storage_key|unitCost|actual_cost|reference:/);
 if(sku==='XD001')await responsive(page,'cart');
 await page.reload({waitUntil:'networkidle'});await decoded(page,'.cart-items img');
 await page.getByRole('link',{name:'Tiếp tục đặt hàng'}).click();
 await expect(page.getByRole('button',{name:'Xác nhận đặt hàng'})).toBeEnabled();
 if(sku==='XD001')await responsive(page,'checkout');
 await page.getByLabel('Tên người nhận').fill('Catalogue test buyer');
 await page.getByLabel('Số điện thoại').fill('0900000001');
 await page.getByLabel('Email nhận mã xác minh đơn hàng').fill(`catalogue_${randomBytes(5).toString('hex')}@example.test`);
 await page.getByRole('button',{name:'Xác nhận đặt hàng'}).click();
 await expect(page.getByRole('heading',{name:/Đã đặt đơn ORD/})).toBeVisible();
 const rows=(await pool.query(`SELECT o.status,o.payment_status,o.total_amount::text,oi.unit_price::text,oi.policy_version,
  r.status AS reservation FROM orders o JOIN order_items oi ON oi.order_id=o.id JOIN inventory_reservations r ON r.order_item_id=oi.id
  WHERE oi.product_id=$1 ORDER BY o.id`,[product])).rows;
 expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({status:'PLACED',payment_status:'UNPAID',unit_price:p.listPrice,reservation:'HELD',policy_version:namespace+'_DEMO-V1'});
 const after=(await pool.query('SELECT quantity_on_hand,reserved_quantity,average_unit_cost::text FROM inventories WHERE product_id=$1',[product])).rows[0];
 expect(after).toEqual({...before,reserved_quantity:before.reserved_quantity+1});
 expect((await pool.query('SELECT count(*)::int n FROM stock_movements WHERE product_id=$1 AND movement_type<>$2',[product,'OPENING'])).rows[0].n).toBe(0);
 expect(watch.errors).toEqual([]);
});
