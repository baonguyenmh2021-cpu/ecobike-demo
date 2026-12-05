import {test,expect} from '@playwright/test';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const {Workbook}=createRequire(import.meta.url)('exceljs');
test('UC45 Accountant downloads actual Excel/PDF with applied filters, errors recover and Manager is refused',async({page})=>{
 const name=process.env.DB_NAME??'';expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['localhost','127.0.0.1']).toContain(process.env.DB_HOST);expect((await(await page.request.get('/api/health/database')).json()).database.database).toBe(name);
 const login=async(actor:string)=>expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_'+actor,password:'Demo@1234'}})).status()).toBe(200);
 await login('accountant');await page.goto('/management/finance-report?from=2100-01-01&to=2100-02-01&channel=POS');await expect(page.getByRole('button',{name:'Tải Excel'})).toBeVisible();
 // Unsaved form edits must not replace the report's applied export criteria.
 await page.getByLabel('Kênh bán').selectOption('ONLINE');
 for(const format of ['Excel','PDF']){
  const waiting=page.waitForEvent('download');await page.getByRole('button',{name:'Tải '+format}).click();const download=await waiting;expect(download.suggestedFilename()).toContain('2100-01-01-2100-02-01-POS');expect(await download.failure()).toBeNull();const buffer=await readFile((await download.path())!);
  if(format==='Excel'){const book=new Workbook();await book.xlsx.load(buffer);const sheet=book.getWorksheet('Phạm vi'),values=sheet.getRows(2,sheet.rowCount-1).map((r:any)=>r.getCell(2).value);expect(values).toContain('POS');expect(values).toContain('2100-01-01');expect(values.some((v:unknown)=>String(v).includes('CURRENT_BALANCE'))).toBe(true);}
  else expect(buffer.subarray(0,5).toString()).toBe('%PDF-');
 }
 await page.route('**/api/reports/export?**',route=>route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Hãy thu hẹp kỳ báo cáo.'})}));await page.getByRole('button',{name:'Tải PDF'}).click();await expect(page.getByRole('status')).toHaveText('Hãy thu hẹp kỳ báo cáo.');await page.unroute('**/api/reports/export?**');
 await login('manager');expect((await page.request.get('/api/reports/export?format=xlsx')).status()).toBe(403);await page.goto('/management/finance-report');await expect(page.getByRole('button',{name:'Tải Excel'})).toHaveCount(0);
});
