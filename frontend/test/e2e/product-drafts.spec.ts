import {expect,test} from '@playwright/test';import {Pool} from 'pg';import {randomUUID} from 'node:crypto';
import {auditAccessibility} from './helpers/accessibility';
test('UC26 warehouse authors technical draft, edits images and submits frozen Owner package without public activation',async({page,request})=>{
 test.setTimeout(90_000);const name=process.env.DB_NAME??'';expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['127.0.0.1','localhost']).toContain(process.env.DB_HOST);expect((await(await request.get('/api/health/database')).json()).database.database).toBe(name);
 const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
 const errors:string[]=[],failed:string[]=[],httpErrors:string[]=[],consoleErrors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>failed.push(r.url()));page.on('response',r=>{if(r.status()>=400)httpErrors.push(`${r.status()} ${r.url()}`)});page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});
 async function widths(prefix:string){for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();if([390,1440].includes(width))await page.screenshot({path:`test-results/${prefix}-${width}.png`,fullPage:true})}}
 try{expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
 expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_warehouse',password:'Demo@1234'}})).status()).toBe(200);
 await page.goto('/management/products');
 await expect(page.getByRole('heading',{name:'Dữ liệu kỹ thuật sản phẩm',exact:true})).toBeVisible();
 const createLink=page.getByRole('link',{name:'Đề xuất SKU mới',exact:true});
 const reloadButton=page.getByRole('button',{name:'Tải lại danh sách',exact:true});
 await expect(createLink).toBeVisible();
 await expect(reloadButton).toBeVisible();
 const [linkStyle,buttonBox]=await Promise.all([
  createLink.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {bg:s.backgroundColor,color:s.color,textDecorationLine:s.textDecorationLine,height:r.height}}),
  reloadButton.boundingBox(),
 ]);
 expect(linkStyle.bg).toBe('rgb(23, 61, 50)');
 expect(linkStyle.color).toBe('rgb(255, 255, 255)');
 expect(linkStyle.textDecorationLine).toBe('none');
 expect(linkStyle.height).toBeGreaterThanOrEqual(46);
 expect(Math.abs(linkStyle.height-(buttonBox?.height??0))).toBeLessThanOrEqual(2);
 await widths('product-draft-list');
 for(const w of [390,768,1024,1440,1920]){await page.setViewportSize({width:w,height:1000});await auditAccessibility(page,w);}
 await createLink.click();
 await expect(page).toHaveURL(/\/management\/products\/new$/);await expect(page.getByLabel('SKU',{exact:true})).toBeVisible();const sku='UI26-'+randomUUID();await page.getByLabel('SKU',{exact:true}).fill(sku);await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Xe đạp bản nháp kiểm thử');
 const category=(await db.query('SELECT id::text id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id,type=(await db.query("SELECT id::text id FROM vehicle_types WHERE code='BICYCLE'")).rows[0].id;
 await page.getByLabel('Danh mục',{exact:true}).selectOption(category);await page.getByLabel('Loại xe kỹ thuật').selectOption(type);await page.getByLabel('Màu sắc').fill('Đen');await page.getByLabel('Mô tả kỹ thuật').fill('Mô tả kỹ thuật được lưu ở PostgreSQL.');
 await page.getByLabel('Vật liệu khung').fill('Thép');await page.getByLabel('Số cấp số').fill('7');await page.getByLabel('Loại phanh').fill('Đĩa');await page.getByLabel('Cỡ khung',{exact:true}).fill('M');await page.getByLabel('Cỡ bánh (inch)').fill('26.00');await widths('product-draft-create');
 await page.getByRole('button',{name:'Lưu SKU nháp',exact:true}).focus();await page.keyboard.press('Enter');await expect(page.getByRole('heading',{name:'Hồ sơ kỹ thuật · '+sku})).toBeVisible();const id=page.url().match(/products\/(\d+)/)![1];await expect(page.getByText('Chưa có liên kết ảnh.',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Sửa dữ liệu kỹ thuật'}).click();await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Xe đạp kiểm thử đã sửa');await page.getByLabel('Lý do sửa nháp').fill('Bổ sung dữ liệu kỹ thuật trước khi trình');await page.getByRole('button',{name:'Lưu sửa nháp',exact:true}).click();await expect(page.getByRole('heading',{name:'Xe đạp kiểm thử đã sửa',exact:true})).toBeVisible();
 for(const n of [1,2]){await page.getByLabel('URL ảnh HTTPS').fill(`https://images.example.test/${sku}-${n}.jpg`);await page.getByLabel('Mô tả ảnh đúng SKU').fill('Ảnh tham chiếu '+n);await page.getByRole('button',{name:'Lưu liên kết ảnh',exact:true}).click();await expect(page.getByText('Ảnh tham chiếu '+n+' · Ảnh chính',{exact:true})).toBeVisible()}
 await page.getByRole('button',{name:'Bỏ liên kết ảnh 2',exact:true}).click();await expect(page.getByText('Ảnh tham chiếu 1 · Ảnh chính',{exact:true})).toBeVisible();await page.reload();await expect(page.getByText('Ảnh tham chiếu 1 · Ảnh chính',{exact:true})).toBeVisible();
 await page.getByLabel('Giá bán đề xuất (VND)').fill('12500000');await page.getByLabel('Hiệu lực đề xuất (giờ địa phương)').fill('2030-12-31T10:00');const policy=(await db.query('SELECT version_code FROM warranty_policies WHERE approved_by IS NOT NULL AND effective_at<now() ORDER BY id LIMIT 1')).rows[0].version_code;await page.getByLabel('Phiên bản bảo hành đề xuất').selectOption(policy);await page.getByLabel('Lý do đề xuất',{exact:true}).fill('Trình gói kỹ thuật giá và bảo hành tới Chủ cửa hàng');await page.getByLabel('Tôi đã kiểm tra các ảnh tham chiếu đúng SKU này').check();await widths('product-draft-proposal');
 await page.getByRole('button',{name:'Trình Chủ cửa hàng qua UC55',exact:true}).focus();await page.keyboard.press('Enter');await expect(page.getByText('PENDING_APPROVAL',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Sửa dữ liệu kỹ thuật'})).toHaveCount(0);await page.reload();await expect(page.getByText('PENDING_APPROVAL',{exact:true})).toBeVisible();await expect(page.getByText('12.500.000 \u20ab',{exact:true})).toBeVisible();await widths('product-draft-submitted');
 expect((await request.get('/api/products/'+sku)).status()).toBe(404);const product=(await db.query('SELECT status,list_price,warranty_policy_version,version FROM products WHERE id=$1',[id])).rows[0];expect(product.status).toBe('PENDING_APPROVAL');expect(product.list_price).toBe('0.00');expect(product.warranty_policy_version).toBeNull();
 const approval=(await db.query("SELECT * FROM approval_requests WHERE ref_type='products' AND ref_id=$1",[id])).rows;expect(approval).toHaveLength(1);expect(approval[0].request_payload.authority).toBe('OWNER');expect(approval[0].request_payload.approvalUseCase).toBe('UC55');expect(approval[0].requested_version).toBe(product.version);expect(approval[0].request_payload.package.proposedPrice).toBe('12500000.00');expect(approval[0].request_payload.package.technical.images).toHaveLength(1);
 expect(errors).toEqual([]);expect(failed).toEqual([]);expect(httpErrors).toEqual([]);expect(consoleErrors).toEqual([]);
 }finally{await db.end()}
});

test('UC26 duplicate and stale editor preserve entered data until explicit recovery; empty filter is honest',async({page,request})=>{
 test.setTimeout(90_000);const name=process.env.DB_NAME??'';expect(name).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);expect(['127.0.0.1','localhost']).toContain(process.env.DB_HOST);expect((await(await request.get('/api/health/database')).json()).database.database).toBe(name);
 let planned=0;const errors:string[]=[],network:string[]=[],consoleErrors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>network.push(r.url()));page.on('response',r=>{if(r.status()===409&&/\/api\/staff\/products(\/\d+)?$/.test(r.url()))planned++;else if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`)});page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('409 (Conflict)'))consoleErrors.push(m.text())});
 expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_warehouse',password:'Demo@1234'}})).status()).toBe(200);const session=await(await page.request.get('/api/auth/me')).json(),options=await(await page.request.get('/api/staff/products/options')).json(),sku='CONFLICT26-'+randomUUID();
 const input={sku,name:'Existing draft',productKind:'ACCESSORY',categoryId:options.categories[0].id,brandId:null,vehicleTypeId:null,description:'Technical accessory',color:'Black',bicycleSpecs:null,electricSpecs:null};
 expect((await page.request.post('/api/staff/products',{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data:input})).status()).toBe(201);
 await page.goto('/management/products/new');await page.getByLabel('SKU',{exact:true}).fill(sku);await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Retained accessory draft');await page.getByLabel('Nhóm sản phẩm').selectOption('ACCESSORY');await page.getByLabel('Danh mục',{exact:true}).selectOption(input.categoryId);await page.getByRole('button',{name:'Lưu SKU nháp',exact:true}).click();await expect(page.getByRole('alert')).toBeVisible();await expect(page.getByLabel('Tên sản phẩm',{exact:true})).toHaveValue('Retained accessory draft');
 for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();if([390,1440].includes(width))await page.screenshot({path:`test-results/product-draft-error-${width}.png`,fullPage:true})}
 await page.getByLabel('SKU',{exact:true}).fill('RECOVER26-'+randomUUID());await page.getByRole('button',{name:'Lưu SKU nháp',exact:true}).click();await expect(page.getByRole('heading',{name:'Retained accessory draft',exact:true})).toBeVisible();const id=page.url().match(/products\/(\d+)/)![1];await page.getByRole('button',{name:'Sửa dữ liệu kỹ thuật'}).click();
 const stale=await(await page.request.get(`/api/staff/products/${id}`)).json();expect((await page.request.patch(`/api/staff/products/${id}`,{headers:{'x-csrf-token':session.csrfToken,'idempotency-key':randomUUID()},data:{...input,sku:stale.sku,name:'Concurrent saved name',expectedVersion:stale.version,reason:'Another warehouse session updates the draft'}})).status()).toBe(200);
 await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Stale retained name');await page.getByLabel('Lý do sửa nháp').fill('Attempt stale edit without silent overwrite');await page.getByRole('button',{name:'Lưu sửa nháp'}).click();await expect(page.getByRole('alert')).toBeVisible();await expect(page.getByLabel('Tên sản phẩm',{exact:true})).toHaveValue('Stale retained name');
 await page.getByRole('button',{name:'Tải lại hồ sơ SKU',exact:true}).click();await expect(page.getByRole('heading',{name:'Concurrent saved name',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Danh sách SKU nội bộ',exact:true}).click();await page.getByLabel('Tên hoặc SKU').fill('NO-MATCH-'+randomUUID());await page.getByRole('button',{name:'Lọc SKU',exact:true}).click();await expect(page.getByText('Chưa có SKU phù hợp.',{exact:true})).toBeVisible();
 expect(planned).toBe(2);expect(errors).toEqual([]);expect(network).toEqual([]);expect(consoleErrors).toEqual([]);
});
