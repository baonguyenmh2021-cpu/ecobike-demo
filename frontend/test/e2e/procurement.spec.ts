import {expect,test} from '@playwright/test';
import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
import {auditAccessibility} from './helpers/accessibility';

test('UC29 to UC31 warehouse reviews low stock, saves exact prices and submits a real approval request',async({page,request})=>{
  test.setTimeout(60_000);
  const name=process.env.DB_NAME??'';
  if(!/^ecobike_test_codex_[a-z0-9_]+$/.test(name)||!['127.0.0.1','localhost'].includes(process.env.DB_HOST??''))throw Error('Isolated database required');
  expect((await (await request.get('/api/health/database')).json()).database.database).toBe(name);
  const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
  const sku=`PO_BROWSER_${randomUUID().slice(0,8)}`,supplierName=`UC31 Browser ${randomUUID().slice(0,8)}`;
  let supplier:string|undefined,product:string|undefined;
  const errors:string[]=[],consoleErrors:string[]=[],networkFailures:string[]=[],httpErrors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text());});
  page.on('requestfailed',request=>networkFailures.push(request.url()));
  page.on('response',response=>{if(response.status()>=400&&!(response.status()===409&&response.url().endsWith('/submit')))httpErrors.push(`${response.status()} ${response.url()}`);});
  try{
    expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
    supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,$2,'ACTIVE') RETURNING id",[randomUUID(),supplierName])).rows[0].id;
    const category=(await db.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
    product=(await db.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES ($1,'Phụ kiện EcoBike kiểm thử đặt hàng nhập','ACCESSORY',$2,200,'ACTIVE') RETURNING id",[sku,category])).rows[0].id;
    await db.query('INSERT INTO inventories(product_id,quantity_on_hand,min_quantity) VALUES ($1,3,5)',[product]);
    expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_warehouse',password:'Demo@1234'}})).ok()).toBeTruthy();
    await page.goto('/management/purchase-orders',{waitUntil:'networkidle'});
    const createAction=page.getByRole('link',{name:'Lập đơn nhập',exact:true});
    await expect(createAction).toHaveAttribute('href','/management/purchase-orders/new');
    await expect(createAction).toHaveCSS('background-color','rgb(23, 61, 50)');
    await expect(createAction).toHaveCSS('color','rgb(255, 255, 255)');
    for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:900});
      await expect(createAction).toBeInViewport();
      expect((await createAction.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await auditAccessibility(page,width);
      await page.screenshot({path:`../test-results/purchase-create-action-list-${width}.png`,fullPage:true});
    }
    const formOptions=page.waitForResponse(r=>r.request().method()==='GET'&&r.url().endsWith('/api/purchase-orders/options?productQuery=&supplierQuery='));
    const formAccess=Promise.all(['stock-count-approvals','staff-account-requests','receipt-dispositions'].map(path=>page.waitForResponse(r=>r.request().method()==='GET'&&r.url().endsWith(`/api/${path}/access`))));
    await createAction.focus();await expect(createAction).toBeFocused();await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/management\/purchase-orders\/new$/);
    await expect(page.getByRole('heading',{name:'Lập đơn nhập',exact:true})).toBeVisible();
    const loadedFormResponses=[await formOptions,...await formAccess];
    for(const response of loadedFormResponses){expect(response.status()).toBe(200);expect(await response.finished()).toBeNull();}
    await expect(page.getByLabel('Nhà cung cấp',{exact:true})).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.goto('/management/inventory/alerts');
    await page.getByLabel('SKU hoặc tên sản phẩm',{exact:true}).fill(sku);
    await page.getByRole('button',{name:'Tìm tồn kho',exact:true}).click();
    await page.getByRole('link',{name:`Xem xét đặt nhập ${sku}`,exact:true}).click();
    await expect(page.getByLabel('SKU hoặc tên sản phẩm',{exact:true})).toHaveValue(sku);
    await page.getByLabel('Tên nhà cung cấp',{exact:true}).fill(supplierName);
    await expect(page.getByRole('button',{name:'Tìm danh mục',exact:true})).toBeEnabled();
    await page.getByRole('button',{name:'Tìm danh mục',exact:true}).click();
    await expect(page.getByLabel('Nhà cung cấp',{exact:true}).getByRole('option',{name:supplierName,exact:true})).toHaveCount(1);
    await page.getByLabel('Nhà cung cấp',{exact:true}).selectOption(supplier!);
    await page.getByLabel('Nhà cung cấp',{exact:true}).focus();await page.keyboard.press('Tab');
    await expect(page.getByLabel('Sản phẩm',{exact:true})).toBeFocused();
    await page.getByLabel('Sản phẩm',{exact:true}).selectOption(product!);
    await page.getByRole('button',{name:'Thêm dòng hàng',exact:true}).click();
    await page.getByLabel(`Số lượng ${sku}`,{exact:true}).fill('3');
    await page.getByLabel(`Đơn giá ${sku}`,{exact:true}).fill('100.25');
    await expect(page.getByText('300,75 ₫',{exact:true})).toBeVisible();
    for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if(width===390||width===1440)await page.screenshot({path:`test-results/procurement-form-${width}.png`,fullPage:true});
    }
    const posted=page.waitForResponse(r=>r.url().endsWith('/api/purchase-orders')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Lưu bản nháp',exact:true}).click();
    const response=await posted;expect(response.status()).toBe(201);const {id}=await response.json();
    await expect(page).toHaveURL(new RegExp(`/management/purchase-orders/${id}$`));
    await expect(page.getByText('Bản nháp',{exact:true})).toBeVisible();
    expect((await db.query('SELECT status,total_amount,approved_at FROM purchase_orders WHERE id=$1',[id])).rows[0]).toEqual({status:'DRAFT',total_amount:'300.75',approved_at:null});
    await db.query("UPDATE suppliers SET status='INACTIVE' WHERE id=$1",[supplier]);
    const rejected=page.waitForResponse(r=>r.url().endsWith(`/api/purchase-orders/${id}/submit`)&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Trình duyệt đơn nhập',exact:true}).click();
    const rejection=await rejected;expect(rejection.status()).toBe(409);
    const retryKey=rejection.request().headers()['idempotency-key'];
    await expect(page.getByRole('alert')).toContainText('Phát sinh xung đột dữ liệu.');
    await expect(page.getByRole('alert')).toContainText('Kiểm tra trạng thái nhà cung cấp, sản phẩm và phiên bản đơn trước khi thử lại.');
    expect((await db.query("SELECT count(*)::int n FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1",[id])).rows[0].n).toBe(0);
    await expect(page.getByRole('button',{name:'Trình duyệt đơn nhập',exact:true})).toBeDisabled();
    await db.query("UPDATE suppliers SET status='ACTIVE' WHERE id=$1",[supplier]);
    const refreshed=page.waitForResponse(r=>r.url().endsWith(`/api/purchase-orders/${id}`)&&r.request().method()==='GET');
    await page.getByRole('button',{name:'Tải lại',exact:true}).click();
    expect((await refreshed).status()).toBe(200);
    await expect(page.getByRole('button',{name:'Trình duyệt đơn nhập',exact:true})).toBeEnabled();
    const submitted=page.waitForResponse(r=>r.url().endsWith(`/api/purchase-orders/${id}/submit`)&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Trình duyệt đơn nhập',exact:true}).click();const submittedResponse=await submitted;
    expect(submittedResponse.status()).toBe(201);expect(submittedResponse.request().headers()['idempotency-key']).toBe(retryKey);
    await expect(page.getByText('Chờ duyệt',{exact:true})).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Đã trình Quản lý duyệt. Chưa gửi nhà cung cấp.');
    const approval=(await db.query("SELECT requested_amount,requested_version,request_payload FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1",[id])).rows;
    expect(approval).toHaveLength(1);expect(approval[0].requested_amount).toBe('300.75');expect(approval[0].requested_version).toBe(2);expect(approval[0].request_payload.approvalUseCase).toBe('UC50');
    expect((await db.query('SELECT quantity_on_hand,reserved_quantity FROM inventories WHERE product_id=$1',[product])).rows[0]).toEqual({quantity_on_hand:3,reserved_quantity:0});
    for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if(width===390||width===1440)await page.screenshot({path:`test-results/procurement-detail-${width}.png`,fullPage:true});
    }
    await page.getByRole('link',{name:'Danh sách đơn nhập',exact:true}).click();
    await page.getByLabel('Trạng thái đơn nhập',{exact:true}).selectOption('SUBMITTED');
    const code=(await db.query('SELECT code FROM purchase_orders WHERE id=$1',[id])).rows[0].code;
    await expect(page.getByRole('link',{name:code,exact:true})).toBeVisible();
    expect(errors).toEqual([]);
    expect(consoleErrors.filter(message=>!message.includes('status of 409'))).toEqual([]);
    expect(networkFailures).toEqual([]);expect(httpErrors).toEqual([]);
  }finally{
    // Unique isolated fixtures retain their original PO/request/audit evidence.
    // Never delete history merely to clean up a browser run.
    await db.end();
  }
});
