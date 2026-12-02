import {expect,test} from '@playwright/test';
import {Pool} from 'pg';
import {randomUUID} from 'node:crypto';
test('UC32 warehouse hands off, retries failed delivery and preserves unpaid COD',async({page,request})=>{
  const name=process.env.DB_NAME??'';if(!/^ecobike_test_codex_[a-z0-9_]+$/.test(name)||!['127.0.0.1','localhost'].includes(process.env.DB_HOST??''))throw Error('Isolated database required');
  expect((await (await request.get('/api/health/database')).json()).database.database).toBe(name);
  const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  try{
    expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
    const product=(await db.query("SELECT i.product_id FROM inventories i JOIN products p ON p.id=i.product_id WHERE p.product_kind='ACCESSORY' AND i.average_unit_cost IS NOT NULL AND i.quantity_on_hand-i.reserved_quantity-i.quarantine_quantity>0 ORDER BY i.quantity_on_hand DESC LIMIT 1")).rows[0].product_id;
    const order=(await db.query("INSERT INTO orders(code,channel,status,payment_status,receiver_name,receiver_phone,shipping_address,subtotal,total_amount,placed_at,fulfillment_method) VALUES ($1,'ONLINE','CONFIRMED','UNPAID','Browser shipping','0900000001','Test address',100,100,now(),'DELIVERY') RETURNING id",[randomUUID()])).rows[0].id;
    const item=(await db.query("INSERT INTO order_items(order_id,product_id,quantity,unit_price,sku_snapshot,name_snapshot) VALUES ($1,$2,1,100,'BROWSER-SHIP','Shipping accessory') RETURNING id",[order,product])).rows[0].id;
    const reservation=(await db.query("INSERT INTO inventory_reservations(order_item_id,quantity,status,expires_at,operation_key) VALUES ($1,1,'HELD',now()+interval '1 hour',$2) RETURNING id",[item,randomUUID()])).rows[0].id;
    await db.query('UPDATE inventories SET reserved_quantity=reserved_quantity+1 WHERE product_id=$1',[product]);
    const carrier=(await db.query("INSERT INTO carriers(name,status) VALUES ('Browser shipping carrier','ACTIVE') RETURNING id")).rows[0].id;
    expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_warehouse',password:'Demo@1234'}})).ok()).toBeTruthy();
    const session=await (await page.request.get('/api/auth/me')).json();
    expect((await page.request.post(`/api/inventory/reservations/${reservation}/issue`,{headers:{'x-csrf-token':session.csrfToken},data:{}})).status()).toBe(201);
    const stock=(await db.query('SELECT quantity_on_hand,reserved_quantity FROM inventories WHERE product_id=$1',[product])).rows[0];
    const tracking=randomUUID();await page.goto('/management/shipments');
    await page.getByLabel('ID đơn nguồn',{exact:true}).fill(order);
    await page.getByLabel('Hãng vận chuyển',{exact:true}).selectOption(carrier);
    await page.getByLabel('Mã vận đơn',{exact:true}).fill(tracking);
    const created=page.waitForResponse(r=>r.url().endsWith('/api/shipments')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Tạo vận đơn',exact:true}).click();
    const response=await created;expect(response.status()).toBe(201);const {shipmentId}=await response.json();
    const row=page.getByRole('row').filter({hasText:tracking});await expect(row).toHaveCount(1);
    async function transition(status:string){
      await row.getByRole('button',{name:'Cập nhật',exact:true}).click();
      await page.getByLabel('Trạng thái mới',{exact:true}).selectOption(status);
      await page.getByLabel('URL bằng chứng giao nhận (HTTPS)',{exact:true}).fill('https://evidence.example.test/browser-shipping');
      if(status==='FAILED')await page.getByLabel('Lý do giao thất bại',{exact:true}).fill('Customer unavailable, retry agreed');
      const posted=page.waitForResponse(r=>r.url().endsWith(`/api/shipments/${shipmentId}`)&&r.request().method()==='PATCH');
      await page.getByRole('button',{name:'Lưu trạng thái',exact:true}).click();expect((await posted).status()).toBe(200);
      await expect(page.getByRole('heading',{name:`Cập nhật ${tracking}`,exact:true})).toHaveCount(0);
      await expect(row.getByRole('button',{name:'Cập nhật',exact:true})).toHaveCount(status==='DELIVERED'?0:1);
    }
    await transition('HANDED_OVER');await expect(row.getByText('Đã bàn giao',{exact:true})).toBeVisible();
    await transition('FAILED');await expect(row.getByText('Giao thất bại',{exact:true})).toBeVisible();
    await transition('HANDED_OVER');await expect(row.getByText('Đã bàn giao',{exact:true})).toBeVisible();
    await transition('DELIVERED');await expect(row.getByText('Đã giao',{exact:true})).toBeVisible();
    const result=(await db.query('SELECT status,payment_status FROM orders WHERE id=$1',[order])).rows[0];expect(result).toEqual({status:'DELIVERED',payment_status:'UNPAID'});
    expect((await db.query('SELECT quantity_on_hand,reserved_quantity FROM inventories WHERE product_id=$1',[product])).rows[0]).toEqual(stock);
    expect((await db.query('SELECT count(*)::int n FROM payments WHERE order_id=$1',[order])).rows[0].n).toBe(0);
    for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);if(width===390||width===1440)await page.screenshot({path:`test-results/shipping-${width}.png`,fullPage:true});}
    expect(errors).toEqual([]);
  }finally{await db.end();}
});

test('UC32 inbound partial delivery is recorded separately from receipt and QC',async({page,request})=>{
  const name=process.env.DB_NAME??'';if(!/^ecobike_test_codex_[a-z0-9_]+$/.test(name)||!['127.0.0.1','localhost'].includes(process.env.DB_HOST??''))throw Error('Isolated database required');
  expect((await (await request.get('/api/health/database')).json()).database.database).toBe(name);
  const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  try{
    expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
    expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_warehouse',password:'Demo@1234'}})).ok()).toBeTruthy();
    const session=await (await page.request.get('/api/auth/me')).json();
    const supplier=(await db.query('SELECT id FROM suppliers ORDER BY id LIMIT 1')).rows[0].id;
    const po=(await db.query("INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount,approved_at) VALUES ($1,$2,$3,'APPROVED',100,now()) RETURNING id",[randomUUID(),supplier,session.user.id])).rows[0].id;
    const carrier=(await db.query("INSERT INTO carriers(name,status) VALUES ('Browser partial carrier','ACTIVE') RETURNING id")).rows[0].id;
    const stock=(await db.query('SELECT * FROM inventories ORDER BY product_id')).rows;
    const tracking=randomUUID();await page.goto('/management/shipments');
    await page.getByLabel('Loại vận chuyển',{exact:true}).selectOption('INBOUND');
    await page.getByLabel('ID đơn nguồn',{exact:true}).fill(po);
    await page.getByLabel('Hãng vận chuyển',{exact:true}).selectOption(carrier);
    await page.getByLabel('Mã vận đơn',{exact:true}).fill(tracking);
    const created=page.waitForResponse(r=>r.url().endsWith('/api/shipments')&&r.request().method()==='POST');
    await page.getByRole('button',{name:'Tạo vận đơn',exact:true}).click();
    const response=await created;expect(response.status()).toBe(201);const {shipmentId}=await response.json();
    const row=page.getByRole('row').filter({hasText:tracking});await expect(row).toHaveCount(1);
    async function transition(status:string,suffix:string){
      await row.getByRole('button',{name:'Cập nhật',exact:true}).click();
      await page.getByLabel('Trạng thái mới',{exact:true}).selectOption(status);
      await page.getByLabel('URL bằng chứng giao nhận (HTTPS)',{exact:true}).fill(`https://evidence.example.test/${suffix}`);
      const posted=page.waitForResponse(r=>r.url().endsWith(`/api/shipments/${shipmentId}`)&&r.request().method()==='PATCH');
      await page.getByRole('button',{name:'Lưu trạng thái',exact:true}).click();expect((await posted).status()).toBe(200);
      await expect(page.getByRole('heading',{name:`Cập nhật ${tracking}`,exact:true})).toHaveCount(0);
    }
    await transition('HANDED_OVER','handoff');await expect(row.getByText('Đã bàn giao',{exact:true})).toBeVisible();
    await transition('PARTIALLY_DELIVERED','partial');await expect(row.getByText('Đã giao một phần',{exact:true})).toBeVisible();
    await page.getByLabel('Trạng thái vận chuyển',{exact:true}).selectOption('PARTIALLY_DELIVERED');
    await expect(row.getByText('Đã giao một phần',{exact:true})).toBeVisible();
    expect((await db.query('SELECT delivered_at FROM shipments WHERE id=$1',[shipmentId])).rows[0].delivered_at).toBeNull();
    for(const width of [390,768,1024,1440,1920]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);if(width===390||width===1440)await page.screenshot({path:`test-results/shipping-partial-${width}.png`,fullPage:true});}
    await page.getByLabel('Trạng thái vận chuyển',{exact:true}).selectOption('');
    await expect(row.getByText('Đã giao một phần',{exact:true})).toBeVisible();
    await transition('DELIVERED','completed');await expect(row.getByText('Đã giao',{exact:true})).toBeVisible();
    expect((await db.query('SELECT status FROM purchase_orders WHERE id=$1',[po])).rows[0].status).toBe('APPROVED');
    expect((await db.query('SELECT count(*)::int n FROM goods_receipts WHERE purchase_order_id=$1',[po])).rows[0].n).toBe(0);
    expect((await db.query('SELECT * FROM inventories ORDER BY product_id')).rows).toEqual(stock);
    expect(errors).toEqual([]);
  }finally{await db.end();}
});
