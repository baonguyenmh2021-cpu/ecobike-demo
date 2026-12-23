import { expect, test } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { auditAccessibility } from './helpers/accessibility';

test('customer gets exact bank instructions after real checkout and in the private order; copying never posts money', async ({ page, context }) => {
  test.setTimeout(120_000);
  const dbName=process.env.DB_NAME??'',host=process.env.DB_HOST??'';
  expect(dbName).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['127.0.0.1','localhost']).toContain(host);
  expect((await(await page.request.get('/api/health/database')).json()).database.database).toBe(dbName);
  const pool=new Pool({host,port:Number(process.env.DB_PORT??5432),database:dbName,
    user:process.env.DB_USER,password:process.env.DB_PASSWORD});
  const suffix=randomUUID().replaceAll('-','').slice(0,12),username=`qr_${suffix}`,sku=`QR_${suffix}`;
  const errors:string[]=[];
  try {
    expect((await pool.query('SELECT current_database() n')).rows[0].n).toBe(dbName);
    const user=(await pool.query(`INSERT INTO users(username,email,role_id,status,password_hash,verified_at,email_verified_at)
      SELECT $1,$2,role_id,'ACTIVE',password_hash,now(),now() FROM users WHERE username='demo_user' RETURNING id`,
      [username,`${username}@example.test`])).rows[0];
    await pool.query(`INSERT INTO customers(user_id,full_name,email) VALUES($1,'QR Browser Buyer',$2)`,[user.id,`${username}@example.test`]);
    const product=(await pool.query(`INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
      list_price,cost_price_reference,warranty_months,battery_warranty_months,warranty_policy_version,status)
      SELECT $1,'QR browser accessory',product_kind,category_id,brand_id,vehicle_type_id,
      22000000,cost_price_reference,warranty_months,battery_warranty_months,warranty_policy_version,'ACTIVE'
      FROM products WHERE status='ACTIVE' AND product_kind='ACCESSORY' ORDER BY id LIMIT 1 RETURNING id`,[sku])).rows[0];
    expect(product).toBeTruthy();
    await pool.query(`INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity)
      VALUES($1,3,0,0)`,[product.id]);
    expect((await page.request.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);
    await context.grantPermissions(['clipboard-read','clipboard-write']);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
    page.on('requestfailed',r=>errors.push(`${r.failure()?.errorText} ${r.url()}`));
    page.on('response',r=>{if(r.status()>=400)errors.push(`${r.status()} ${r.url()}`)});
    await page.goto(`/products/${sku}`);
    await page.getByRole('button',{name:'Thêm vào giỏ',exact:true}).click();
    await page.getByRole('link',{name:'Xem giỏ hàng',exact:true}).click();
    await page.getByRole('link',{name:'Tiếp tục đặt hàng',exact:true}).click();
    await page.getByRole('radio',{name:/Chuyển khoản/}).check();
    await page.getByLabel('Tên người nhận').fill('QR Browser Buyer');
    await page.getByLabel('Số điện thoại',{exact:true}).fill('0900000001');
    await page.getByLabel('Email nhận mã xác minh đơn hàng').fill(`${username}@example.test`);
    const placedResponse=page.waitForResponse(r=>r.url().endsWith('/api/orders')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Xác nhận đặt hàng',exact:true}).click();
    const placed=await(await placedResponse).json() as {id:string;code:string;total:string};
    const instructions=page.getByRole('region',{name:'Hướng dẫn chuyển khoản'});
    await expect(instructions).toBeVisible();
    await expect(instructions.getByText('22.000.000 ₫',{exact:true})).toBeVisible();
    await expect(instructions.getByText(`ECO ${placed.code}`,{exact:true})).toBeVisible();
    const original=readFileSync('src/assets/payments/bidv-qr.png');
    const originalHash=createHash('sha256').update(original).digest('hex');
    expect(originalHash).toBe('d5b35c763c2df6003aa2b00282fd41cb4d709996c2f055f235a8fd4052293f66');
    await expect(instructions.getByRole('img')).toBeVisible();
    await expect.poll(()=>instructions.getByRole('img').evaluate((el:HTMLImageElement)=>
      el.complete&&el.naturalWidth===701&&el.naturalHeight===860)).toBe(true);
    await expect(instructions.getByText(/Ảnh QR chưa sẵn sàng/)).toHaveCount(0);
    const downloaded=page.waitForEvent('download');
    await instructions.getByRole('link',{name:'Tải ảnh QR'}).click();
    const download=await downloaded;
    expect(download.suggestedFilename()).toBe('ecobike-bidv-qr-co-dinh.png');
    const downloadedPath=test.info().outputPath('downloaded-bank-qr.png');
    await download.saveAs(downloadedPath);
    expect(createHash('sha256').update(readFileSync(downloadedPath)).digest('hex')).toBe(originalHash);
    await instructions.getByRole('button',{name:'Sao chép nội dung',exact:true}).focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(`ECO ${placed.code}`);
    await instructions.getByRole('button',{name:'Sao chép thông tin thanh toán',exact:true}).click();
    const copied=(await page.evaluate(()=>navigator.clipboard.readText())).replaceAll('\r\n','\n');
    expect(copied).toContain(`Số tiền: 22000000 VND\nNội dung: ECO ${placed.code}`);
    for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:1000});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await auditAccessibility(page,width);
      await page.screenshot({path:`../test-results/bank-transfer-checkout-${width}.png`,fullPage:true});
    }
    await page.goto(`/account/orders/${placed.code}`);
    await expect(page.getByRole('heading',{name:'Thông tin đơn hàng',exact:true})).toBeVisible();
    await expect(instructions).toBeVisible();
    await expect(instructions.getByRole('img')).toBeVisible();
    await expect(instructions.getByRole('link',{name:'Tải ảnh QR'})).toBeVisible();
    for(const width of [390,768,1024,1440,1920]){
      await page.setViewportSize({width,height:1000});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await auditAccessibility(page,width);
      await page.screenshot({path:`../test-results/bank-transfer-account-${width}.png`,fullPage:true});
    }
    const source=(await pool.query(`SELECT o.status,o.payment_status,
      (SELECT count(*)::int FROM payments p WHERE p.order_id=o.id) payments,
      (SELECT count(*)::int FROM cash_transactions c WHERE c.source_type='PAYMENT'
        AND c.source_id IN(SELECT p.id FROM payments p WHERE p.order_id=o.id)) cash,
      i.quantity_on_hand,i.reserved_quantity FROM orders o JOIN inventories i ON i.product_id=$2 WHERE o.id=$1`,[placed.id,product.id])).rows[0];
    expect(source).toEqual({status:'PLACED',payment_status:'UNPAID',payments:0,cash:0,quantity_on_hand:3,reserved_quantity:1});
    // Expiry is a server fixture change, never an automatic payment/stock action by the UI.
    await pool.query(`UPDATE orders SET hold_expires_at=now()-interval '1 second' WHERE id=$1`,[placed.id]);
    await page.reload();
    await expect(page.getByRole('heading',{name:'Thông tin đơn hàng',exact:true})).toBeVisible();
    await expect(instructions).toHaveCount(0);
    expect(errors).toEqual([]);
  }finally{await pool.end()}
});
