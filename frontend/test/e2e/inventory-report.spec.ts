import {test,expect,type APIRequestContext,type Page} from '@playwright/test';
import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import {auditAccessibility} from './helpers/accessibility';

async function assertTestDatabase(request:APIRequestContext) {
  const name=process.env.DB_NAME??'';
  expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['127.0.0.1','localhost']).toContain(process.env.DB_HOST);
  for(const key of ['INVENTORY_ALERT_WORKER_ENABLED','PRICING_WORKER_ENABLED','HOLD_SWEEP_ENABLED']) expect(process.env[key]).not.toBe('true');
  expect((await(await request.get('/api/health/database')).json()).database.database).toBe(name);
  return name;
}
async function fixture(request:APIRequestContext) {
  const name=await assertTestDatabase(request);
  const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
  try {
    expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
    const prefix='REPORT-UI-'+randomUUID(),category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id,products=[];
    for(const kind of ['ACCESSORY','VEHICLE']) {
      const p=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status,vehicle_type_id) VALUES ($1,$2,$3::text,$4,100,'ACTIVE',CASE WHEN $3::text='VEHICLE' THEN (SELECT id FROM vehicle_types WHERE code='BICYCLE') ELSE NULL END) RETURNING id::text id,sku",[prefix+'-'+kind,'SKU đối soát tồn kho',kind,category])).rows[0];
      await db.query('INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity,average_unit_cost) VALUES ($1,$2,1,1,13,50)',[p.id,kind==='ACCESSORY'?14:3]);
      if(kind==='VEHICLE') for(const [i,status] of ['QC_PENDING','AVAILABLE','AVAILABLE','LOST','DELIVERED'].entries()) await db.query('INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost) VALUES ($1,$2,$3,50)',[p.id,prefix+'-FRAME-'+i,status]);
      products.push(p);
    }
    const a=products[0];
    for(const [qty,at] of [[10,'2026-10-30T00:00:00Z'],[5,'2026-10-31T17:00:00Z'],[-2,'2026-11-30T16:59:59.999Z'],[1,'2026-11-30T17:00:00Z']]) await db.query("INSERT INTO stock_movements(product_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,occurred_at) VALUES ($1,'REPORT_FIXTURE',$2,50,'REPORT_FIXTURE',$1,$3,$4)",[a.id,qty,'report-ui:'+randomUUID(),at]);
    for(let i=0;i<20;i++) await db.query("INSERT INTO stock_movements(product_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,occurred_at) VALUES ($1,'REPORT_FIXTURE',$2,50,'REPORT_FIXTURE',$1,$3,$4)",[a.id,i%2===0?1:-1,'report-ui:'+randomUUID(),new Date(Date.UTC(2026,10,10,0,0,i))]);
    const unchanged=async()=>({inventories:(await db.query('SELECT * FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY product_id',[products.map(p=>p.id)])).rows,units:(await db.query('SELECT * FROM vehicle_units WHERE product_id=ANY($1::bigint[]) ORDER BY id',[products.map(p=>p.id)])).rows,movements:(await db.query('SELECT * FROM stock_movements WHERE product_id=ANY($1::bigint[]) ORDER BY id',[products.map(p=>p.id)])).rows});
    return {db,products,unchanged};
  } catch(error) {await db.end();throw error;}
}
async function login(page:Page,actor='manager') {await assertTestDatabase(page.request);expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_'+actor,password:'Demo@1234'}})).status()).toBe(200);}
const period='from=2026-11-01&to=2026-12-01';

test('UC53 real manager report filters, ledger, independent pages, serial history, five widths and keyboard',async({page,request})=>{
  test.setTimeout(180000);const f=await fixture(request),errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('requestfailed',r=>errors.push(r.url()));page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`);});
  try {
    const before=await f.unchanged();await login(page);
    await page.waitForLoadState('networkidle');
    await page.goto('/management/inventory-report?'+period+'&sku='+f.products[0].sku);
    await expect(page.getByRole('link',{name:f.products[0].sku,exact:true})).toBeVisible();
    await expect(page.getByText('15 / 12 / 3',{exact:true})).toBeVisible();await expect(page.getByText('Khớp sổ',{exact:false})).toBeVisible();
    for(const width of [390,768,1024,1440,1920]) {
      await page.setViewportSize({width,height:1000});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await auditAccessibility(page,width);
      await page.screenshot({path:`test-results/inventory-report-list-qa-${width}.png`,fullPage:true});
    }
    await page.getByRole('link',{name:f.products[0].sku,exact:true}).click();
    await expect(page.getByRole('heading',{name:'Biến động trong kỳ',exact:true})).toBeVisible();
    const movement=page.getByRole('navigation',{name:'Phân trang biến động'});
    await expect(movement.getByText('Trang 1 / 2')).toBeVisible();await movement.getByRole('button',{name:'Trang sau'}).click();
    await expect(movement.getByText('Trang 2 / 2')).toBeVisible();expect(new URL(page.url()).searchParams.get('from')).toBe('2026-11-01');
    await movement.getByRole('button',{name:'Trang trước'}).click();await expect(movement.getByText('Trang 1 / 2')).toBeVisible();
    // Full-document navigation must not abort a still-running management
    // capability request from the preceding SPA transition. Preserve strict
    // network-error monitoring instead of ignoring aborted requests.
    await page.waitForLoadState('networkidle');
    await page.goto('/management/inventory-report/'+f.products[1].id+'?'+period);
    await expect(page.getByRole('cell',{name:'LOST',exact:true})).toBeVisible();
    await expect(page.getByText('3 serial vật lý · Khớp số tồn vật lý')).toBeVisible();
    await expect(page.getByRole('cell').filter({hasText:'Cần đối soát sổ'})).toBeVisible();
    for(const width of [390,768,1024,1440,1920]) {
      await page.setViewportSize({width,height:1000});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await auditAccessibility(page,width);
      await page.screenshot({path:`test-results/inventory-report-qa-${width}.png`,fullPage:true});
    }
    const end=page.getByLabel('Đến ngày (không gồm)'),submit=page.getByRole('button',{name:'Xem báo cáo',exact:true});await end.focus();
    // Native Chrome date inputs have separately tabbable day/month/year/calendar segments.
    for(let i=0;i<8&&!(await submit.evaluate(e=>e===document.activeElement));i++) await page.keyboard.press('Tab');
    await expect(submit).toBeFocused();
    expect(await submit.evaluate(e=>getComputedStyle(e).outlineStyle)).toBe('solid');
    await page.screenshot({path:'test-results/inventory-report-keyboard-focus.png',fullPage:true});
    await page.keyboard.press('Enter');await expect(page.getByRole('cell',{name:'LOST',exact:true})).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await f.unchanged()).toEqual(before);expect(errors).toEqual([]);
  }finally{await f.db.end();}
});

test('UC53 empty, invalid period recovery and public/warehouse privacy use real API',async({page,request})=>{
  test.setTimeout(90000);expect((await request.get('/api/reports/inventory')).status()).toBe(401);
  await login(page);await page.goto('/management/inventory-report?'+period+'&sku=NONEXISTENT-'+randomUUID());
  await expect(page.getByText('Không có SKU phù hợp.')).toBeVisible();await auditAccessibility(page,1440);
  await page.goto('/management/inventory-report?from=2026-02-30&to=2026-12-01');
  await expect(page.getByRole('alert')).toContainText('Dữ liệu yêu cầu không hợp lệ.');
  await expect(page.getByRole('alert')).toContainText('từ ngày nhỏ hơn đến ngày');
  await auditAccessibility(page,1440);await page.getByLabel('Từ ngày').fill('2026-11-01');
  await page.getByRole('button',{name:'Xem báo cáo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Tồn hiện tại & biến động trong kỳ'})).toBeVisible();
  await page.request.post('/api/auth/logout',{headers:{'x-csrf-token':(await(await page.request.get('/api/auth/me')).json()).csrfToken}});
  await login(page,'warehouse');await page.goto('/management/inventory-report?'+period);
  expect((await page.request.get('/api/reports/inventory?'+period)).status()).toBe(403);
  await expect(page.getByRole('alert').getByRole('heading',{name:'Không có quyền truy cập trang này',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Báo cáo tồn kho',exact:true})).toHaveCount(0);
  await expect(page.getByRole('table')).toHaveCount(0);await auditAccessibility(page,1440);
});
