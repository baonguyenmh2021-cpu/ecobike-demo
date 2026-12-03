import { expect, test } from '@playwright/test';
import {Pool} from 'pg';import {randomUUID} from 'node:crypto';

test.beforeEach(async ({ request }) => {
  const response = await request.get('/api/health/database');
  expect(response.ok()).toBeTruthy();
  const health = await response.json() as { database: { database: string } };
  expect(health.database.database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
});

test('catalogue renders exact maximum decimal prices and keeps private reference URLs unpublished',async({page,request})=>{
 test.setTimeout(90_000);const name=process.env.DB_NAME??'';expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['127.0.0.1','localhost']).toContain(process.env.DB_HOST);expect((await(await request.get('/api/health/database')).json()).database.database).toBe(name);const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});const errors:string[]=[],failed:string[]=[],bad:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('requestfailed',r=>failed.push(r.url()));page.on('response',r=>{if(r.status()>=400)bad.push(`${r.status()} ${r.url()}`)});
 try{expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);const category=(await db.query("SELECT category_id FROM products WHERE product_kind='ACCESSORY' AND status='ACTIVE' ORDER BY id LIMIT 1")).rows[0].category_id,sku='EXACT-UI-'+randomUUID(),id=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Phụ kiện kiểm thử giá chính xác','ACCESSORY',$2,9999999999999999.99,'ACTIVE') RETURNING id",[sku,category])).rows[0].id;
 await db.query("INSERT INTO product_images(product_id,image_url,storage_key,alt_text,is_primary,sort_order) VALUES ($1,'https://unpublished.example.test/metadata-only.jpg',$2,'Private reference only',true,1)",[id,'reference:'+randomUUID()]);const expected='9.999.999.999.999.999,99 ₫';
 for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});for(const [kind,path] of [['list','/products?q='+encodeURIComponent(sku)],['detail','/products/'+sku],['home','/']]){await page.goto(path);await expect(kind==='home'?page.locator('.home-product').filter({hasText:sku}).getByText(expected,{exact:true}):page.getByText(expected,{exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();expect(await page.locator('img[src*="unpublished.example.test"]').count()).toBe(0);if([390,1440].includes(width))await page.screenshot({path:`test-results/catalog-exact-${kind}-${width}.png`,fullPage:true})}}
 expect(errors).toEqual([]);expect(failed).toEqual([]);expect(bad).toEqual([]);expect((await db.query('SELECT count(*)::int n FROM product_images WHERE product_id=$1',[id])).rows[0].n).toBe(1);
 }finally{await db.end()}
});

test('catalog filtering and product detail use live PostgreSQL', async ({ page }) => {
  await page.goto('/products');
  await expect(page.getByRole('heading', { name: 'Sản phẩm', exact: true })).toBeVisible();
  await expect(page.locator('.product-card')).toHaveCount(12);
  const sku = await page.locator('.product-card .sku').first().textContent();
  await page.getByLabel('Tên hoặc mã SKU').fill(sku!);
  await page.getByRole('button', { name: 'Áp dụng bộ lọc' }).click();
  await expect(page.locator('.product-card')).toHaveCount(1);
  await page.locator('.product-card a').click();
  await expect(page).toHaveURL(/\/products\//);
  await expect(page.getByText(`Mã sản phẩm: ${sku}`)).toBeVisible();
  await page.getByRole('link', { name: 'Tất cả sản phẩm' }).click();
  await page.getByLabel('Giá từ').fill('200');
  await page.getByLabel('Giá đến').fill('100');
  await page.getByRole('button', { name: 'Áp dụng bộ lọc' }).click();
  await expect(page.getByRole('alert')).toContainText('Giá từ');
});

test('catalog and detail fit required viewports', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/products');
  await expect(page.locator('.product-card').first()).toBeVisible();
  const sku = await page.locator('.product-card .sku').first().textContent();
  for (const width of [390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/products', `/products/${sku}`]) {
      await page.goto(route);
      await expect(page.locator('.store-main h1')).toBeVisible();
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `test-results/catalog-${route === '/products' ? 'list' : 'detail'}-${width}.png`, fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});

test('eligible public promotion is presented as a conditional preview', async ({ page }) => {
  await page.goto('/products/XD001');
  await expect(page.getByRole('heading', { name: 'Ưu đãi tham khảo' })).toBeVisible();
  await expect(page.getByText('ECO10')).toBeVisible();
  await expect(page.getByText('EXPIRED10')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/catalog-promotion-preview.png', fullPage: true });
});
