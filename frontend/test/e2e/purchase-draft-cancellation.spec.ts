import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { monitor, poolFor, seedIdentity } from './helpers/account-acceptance';
import { auditAccessibility } from './helpers/accessibility';

test('UC31 warehouse cancels a draft with lost response, preserves source history and safely replays the original intent', async ({ page }) => {
  test.setTimeout(120_000);
  const pool = await poolFor(page), watch = monitor(page);
  try {
    const username = `dc_${randomUUID().replaceAll('-','').slice(0,12)}`;
    await seedIdentity(pool,username,'demo_warehouse',{employee:true});
    expect((await page.request.post('/api/auth/login',{data:{identifier:username,password:'Demo@1234'}})).status()).toBe(200);
    const me = await (await page.request.get('/api/auth/me')).json();
    const optionsResponse = await page.request.get('/api/purchase-orders/options');expect(optionsResponse.status()).toBe(200);
    const options = await optionsResponse.json(), product = options.products[0], supplier = options.suppliers[0];
    expect(Boolean(product?.id && supplier?.id)).toBe(true);
    const created = await page.request.post('/api/purchase-orders',{
      headers:{'X-CSRF-Token':me.csrfToken,'Idempotency-Key':randomUUID()},
      data:{supplierId:supplier.id,lines:[{productId:product.id,quantity:1,unitCost:'123.45'}]},
    });expect(created.status()).toBe(201);const {id} = await created.json();
    const snapshot = async () => ({
      po:(await pool.query('SELECT status,version,total_amount,approved_at FROM purchase_orders WHERE id=$1',[id])).rows[0],
      lines:(await pool.query('SELECT id,product_id,quantity_ordered,quantity_received,unit_cost FROM purchase_order_items WHERE purchase_order_id=$1 ORDER BY purchase_order_items.id',[id])).rows,
      stock:(await pool.query('SELECT quantity_on_hand,reserved_quantity,quarantine_quantity,version FROM inventories WHERE product_id=$1',[product.id])).rows,
      effects:(await pool.query(`SELECT
        (SELECT count(*)::int FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1) AS approvals,
        (SELECT count(*)::int FROM debts WHERE source_type='PURCHASE_ORDER' AND source_id=$1) AS debts,
        (SELECT count(*)::int FROM cash_transactions WHERE source_type='PURCHASE_ORDER' AND source_id=$1) AS cash,
        (SELECT count(*)::int FROM goods_receipts WHERE purchase_order_id=$1) AS receipts,
        (SELECT count(*)::int FROM shipments WHERE purchase_order_id=$1) AS shipments,
        (SELECT count(*)::int FROM stock_movements WHERE source_type='PURCHASE_ORDER' AND source_id=$1) AS movements,
        (SELECT count(*)::int FROM audit_logs WHERE action='PROCUREMENT_OPERATION' AND after_json->'payload'->>'action'='CANCEL_DRAFT' AND after_json->'payload'->>'id'=$1::text) AS cancellations`,[id])).rows[0],
    });
    const before = await snapshot();
    await page.goto(`/management/purchase-orders/${id}`,{waitUntil:'networkidle'});
    await page.getByText('Hủy bản nháp',{exact:true}).focus();await page.keyboard.press('Enter');
    const reason='Kho không còn nhu cầu xử lý bản nháp này';
    await page.getByLabel('Lý do hủy đơn nháp').fill(reason);
    for(const width of [390,768,1024,1440,1920]) {
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await auditAccessibility(page,width);
      await page.screenshot({path:`../test-results/purchase-draft-cancel-form-${width}.png`,fullPage:true});
    }
    let requests=0,key='',release!:()=>void,committed!:()=>void,failed!:(cause:unknown)=>void;
    const gate=new Promise<void>(r=>{release=r;}),done=new Promise<void>((resolve,reject)=>{committed=resolve;failed=reject;});
    const path=`/api/purchase-orders/${id}/cancel-draft`,pattern=`**${path}`;
    page.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith(path)){requests++;key=r.headers()['idempotency-key']??'';}});
    await page.route(pattern,async route=>{
      try{expect((await route.fetch({maxRetries:0,maxRedirects:0})).status()).toBe(201);committed();await gate;}
      catch(cause){failed(cause);}finally{await route.abort('failed');}
    });
    const cancel=page.getByRole('button',{name:'Hủy đơn nháp',exact:true});
    await watch.step('abort','POST',new RegExp(`${path}$`),async()=>{
      try{
        await cancel.click();await done;
        await cancel.evaluate(button=>{button.closest('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});
      }finally{release();}
      await expect(page.getByRole('alert')).toContainText('Chưa nhận được kết quả thao tác.');
      await page.waitForLoadState('networkidle');
    });
    await page.unroute(pattern);expect(requests).toBe(1);expect(Boolean(key)).toBe(true);
    await expect(cancel).toBeDisabled();await expect(page.getByRole('button',{name:'Trình duyệt đơn nhập',exact:true})).toBeDisabled();
    await expect(page.getByLabel('Lý do hủy đơn nháp')).toHaveValue(reason);
    const after=await snapshot();
    expect(after).toEqual({...before,po:{...before.po,status:'CANCELED',version:2},effects:{...before.effects,cancellations:1}});
    await page.getByRole('button',{name:'Tải lại',exact:true}).click();
    await expect(page.getByText('Đã hủy',{exact:true})).toBeVisible();
    await expect(page.getByRole('heading',{name:'Thông tin hủy đơn',exact:true})).toBeVisible();
    await expect(page.getByText(reason,{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Hủy đơn nháp',exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Trình duyệt đơn nhập',exact:true})).toHaveCount(0);
    const replay=await page.request.post(path,{headers:{'X-CSRF-Token':me.csrfToken,'Idempotency-Key':key},data:{expectedVersion:1,reason}});
    expect(replay.status()).toBe(201);expect((await replay.json()).status).toBe('CANCELED');
    expect(await snapshot()).toEqual(after);expect(requests).toBe(1);expect(watch.errors).toEqual([]);
  }finally{await pool.end();}
});
