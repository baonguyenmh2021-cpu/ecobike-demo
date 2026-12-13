import {expect,test} from '@playwright/test';
import {createRequire} from 'node:module';
import {monitor,poolFor} from './helpers/account-acceptance';
import {auditAccessibility} from './helpers/accessibility';
const {createCatalogPrecisionFixture,retireCatalogPrecisionFixture}=createRequire(import.meta.url)('../../../backend/test/helpers/catalog-precision-fixture.cjs');
test('UC04/05 real exact promotion projection, price filters and responsive readable offers',async({page})=>{
  test.setTimeout(120_000);const pool=await poolFor(page),watch=monitor(page);let f;
  try{
    f=await createCatalogPrecisionFixture(pool);const before=(await pool.query('SELECT * FROM promotions WHERE id=ANY($1::bigint[]) ORDER BY id',[f.ids])).rows;
    await page.goto(`/products/${f.sku}`,{waitUntil:'networkidle'});
    await expect(page.getByText('Giảm 9.999.999.999.999.999,99 ₫, tối đa 9.999.999.999.999.999,99 ₫ · Đơn từ 9.999.999.999.999.999,98 ₫',{exact:true})).toBeVisible();
    await expect(page.getByText('Giảm 12.5%, tối đa 9.999.999.999.999.999,97 ₫',{exact:true})).toBeVisible();await expect(page.getByText('Giảm 0,01 ₫',{exact:true})).toBeVisible();
    for(const kind of ['private','pos','expired'])await expect(page.getByText(f.codes[kind],{exact:true})).toHaveCount(0);
    for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await auditAccessibility(page,width);
      await page.screenshot({path:`../test-results/catalog-exact-promotion-${width}.png`,fullPage:true});
    }
    await page.getByRole('link',{name:'Tất cả sản phẩm'}).click();await page.waitForLoadState('networkidle');await page.getByLabel('Tên hoặc mã SKU').fill(f.sku);
    await page.getByLabel('Giá từ').fill('9999999999999999.99');await page.getByLabel('Giá đến').fill('9999999999999999.98');let writes=0;page.on('request',r=>{if(new URL(r.url()).pathname==='/api/products')writes++;});
    await page.getByRole('button',{name:'Áp dụng bộ lọc'}).click();await expect(page.getByRole('alert')).toContainText('Giá từ không được lớn hơn');expect(writes).toBe(0);
    await page.getByLabel('Giá đến').fill('9999999999999999.99');await page.getByRole('button',{name:'Áp dụng bộ lọc'}).click();await expect(page.locator('.product-card')).toHaveCount(1);await expect(page.locator('.product-card')).toContainText(f.sku);await page.waitForLoadState('networkidle');expect(writes).toBe(1);
    expect((await page.request.get(`/api/products?q=${f.sku}&minPrice=9999999999999999.99&maxPrice=9999999999999999.98`)).status()).toBe(400);
    expect((await pool.query('SELECT * FROM promotions WHERE id=ANY($1::bigint[]) ORDER BY id',[f.ids])).rows).toEqual(before);expect(watch.errors).toEqual([]);
  }finally{await retireCatalogPrecisionFixture(pool,f);await pool.end();}
});
