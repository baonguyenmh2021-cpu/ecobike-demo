import {test,expect} from '@playwright/test';
import {auditAccessibility} from './helpers/accessibility';
import {monitor} from './helpers/account-acceptance';

test('Public contact and footer work without login at all five widths',async({page})=>{
 test.setTimeout(120000);const watch=monitor(page);
 await page.goto('/contact',{waitUntil:'networkidle'});
 await expect(page.getByRole('heading',{level:1})).toHaveText('Bạn cần hỗ trợđiều gì hôm nay?');
 await expect(page.locator('.contact-email-address')).toHaveAttribute('href','mailto:baonguyenmh2021@gmail.com');
 await expect(page.getByRole('link',{name:'Viết email'})).toHaveAttribute('href',/^mailto:baonguyenmh2021@gmail\.com\?subject=/);
 const footer=page.getByRole('contentinfo');await expect(footer).toBeVisible();
 for(const link of await footer.locator('a').all())expect(await link.getAttribute('href')).not.toBe('#');
 for(const width of [390,768,1024,1440,1920]){
  await page.setViewportSize({width,height:1000});await auditAccessibility(page,width);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(width===390||width===1440)await page.screenshot({path:`../test-results/contact-${width}.png`,fullPage:true});
 }
 const question=page.locator('summary').first();await question.focus();await page.keyboard.press('Enter');await expect(page.locator('details').first()).toHaveAttribute('open','');
 await footer.getByRole('button',{name:'Về đầu trang'}).click();await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
 await page.reload({waitUntil:'networkidle'});await expect(page.getByRole('heading',{level:1})).toBeVisible();
 await page.getByRole('navigation',{name:'Điều hướng cửa hàng'}).getByRole('link',{name:'Sản phẩm',exact:true}).click();await expect(page).toHaveURL(/\/products$/);
 await page.getByRole('navigation',{name:'Điều hướng cửa hàng'}).getByRole('link',{name:'Liên hệ',exact:true}).click();await expect(page).toHaveURL(/\/contact$/);
 expect(watch.errors).toEqual([]);
});

test('Home uses one shared footer and login keeps its focused layout',async({page})=>{
 const watch=monitor(page);await page.goto('/',{waitUntil:'networkidle'});
 await expect(page.getByRole('contentinfo')).toHaveCount(1);
 await page.getByRole('contentinfo').getByRole('link',{name:'Liên hệ',exact:true}).click();await expect(page).toHaveURL(/\/contact$/);
 await watch.step(401,'GET',/\/api\/auth\/me$/,async()=>{
  await page.goto('/login',{waitUntil:'networkidle'});await expect(page.getByRole('contentinfo')).toHaveCount(0);
 });
 expect(watch.errors).toEqual([]);
});
