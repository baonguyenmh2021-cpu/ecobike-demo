import { test, expect } from '@playwright/test';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';

test('UC40/41 accountant pays a supplier and linked cash is posted once', async ({page,request}) => {
  const name=process.env.DB_NAME ?? '';
  if(!/^ecobike_test_codex_[a-z0-9_]+$/.test(name) || !['127.0.0.1','localhost'].includes(process.env.DB_HOST ?? '')) throw Error('Isolated database required');
  const health=await (await request.get('/api/health/database')).json();
  expect(health.database.database).toBe(name);
  const db=new Pool({host:process.env.DB_HOST,port:Number(process.env.DB_PORT ?? 5432),database:name,user:process.env.DB_USER,password:process.env.DB_PASSWORD});
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  try {
    expect((await db.query('SELECT current_database() name')).rows[0].name).toBe(name);
    const actor=(await db.query("SELECT id FROM users WHERE username='demo_accountant'")).rows[0].id;
    const label=`Browser supplier ${randomUUID().slice(0,8)}`;
    const supplier=(await db.query("INSERT INTO suppliers(code,name,status) VALUES ($1,$2,'ACTIVE') RETURNING id",[randomUUID(),label])).rows[0].id;
    const purchase=(await db.query("INSERT INTO purchase_orders(code,supplier_id,created_by,status,total_amount) VALUES ($1,$2,$3,'DRAFT',125000) RETURNING id",[randomUUID(),supplier,actor])).rows[0].id;
    const debt=(await db.query("INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,paid_amount,status,due_at) VALUES ('SUPPLIER',$1,'PURCHASE_ORDER',$2,125000,0,'OPEN','2000-01-01') RETURNING id",[supplier,purchase])).rows[0].id;
    expect((await page.request.post('/api/auth/login',{data:{identifier:'demo_accountant',password:'Demo@1234'}})).ok()).toBeTruthy();
    await page.goto('/management/debts');
    await expect(page.getByRole('heading',{name:'Quản lý công nợ'})).toBeVisible();
    const row=page.getByRole('row').filter({hasText:label});
    await row.getByRole('button',{name:'Thanh toán',exact:true}).click();
    await page.getByLabel('Số tiền thanh toán',{exact:true}).fill('125000');
    const posted=page.waitForResponse(response=>response.url().endsWith(`/api/debts/${debt}/payments`) && response.request().method()==='POST');
    await row.getByRole('button',{name:'Xác nhận',exact:true}).click();
    const response=await posted;
    expect(response.status()).toBe(201);
    expect((await response.json()).changed).toBe(true);
    await expect(row.getByRole('cell',{name:'PAID',exact:true})).toBeVisible();
    await expect(row.getByRole('button',{name:'Thanh toán',exact:true})).toHaveCount(0);
    const result=(await db.query("SELECT d.paid_amount,d.status,count(c.id)::int cash_count FROM debts d JOIN debt_payments p ON p.debt_id=d.id JOIN cash_transactions c ON c.id=p.cash_transaction_id WHERE d.id=$1 GROUP BY d.id",[debt])).rows[0];
    expect(result).toEqual({paid_amount:'125000.00',status:'PAID',cash_count:1});
    for(const width of [390,768,1024,1440,1920]) {
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if(width===390 || width===1440) await page.screenshot({path:`test-results/debts-${width}.png`,fullPage:true});
    }
    expect(errors).toEqual([]);
    await page.getByRole('link',{name:'Sổ thu chi',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Sổ thu chi',exact:true})).toBeVisible();
    const payment=(await db.query(`SELECT p.id,
      to_char(c.txn_date AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') AS day,
      to_char((c.txn_date AT TIME ZONE 'Asia/Ho_Chi_Minh')::date+1,'YYYY-MM-DD') AS next
      FROM debt_payments p JOIN cash_transactions c ON c.id=p.cash_transaction_id WHERE p.debt_id=$1`,[debt])).rows[0];
    const source=payment.id;
    // Other retained fixtures may have future dates. Select the actual posted
    // day before asserting this new source, rather than assuming page one.
    await page.getByLabel('Từ ngày',{exact:true}).fill(payment.day);
    await page.getByLabel('Đến ngày (không gồm)',{exact:true}).fill(payment.next);
    const cashRow=page.getByRole('row').filter({hasText:`DEBT_PAYMENT #${source}`});
    await expect(cashRow).toHaveCount(1);
    await expect(cashRow.getByRole('cell',{name:'Chi',exact:true})).toBeVisible();
    for(const width of [390,768,1024,1440,1920]) {
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if(width===390 || width===1440) await page.screenshot({path:`test-results/cash-${width}.png`,fullPage:true});
    }
    await page.goto('/management/debts');
    await row.getByRole('link',{name:label,exact:true}).click();
    await expect(page.getByRole('heading',{name:'Lịch sử thanh toán'})).toBeVisible();
    await expect(page.getByRole('cell',{name:'demo_accountant',exact:true})).toBeVisible();
    await expect(page.getByRole('cell',{name:'BANK',exact:true})).toBeVisible();
    await expect(page.getByRole('cell').filter({hasText:'POSTED'})).toHaveCount(1);
    for(const width of [390,768,1024,1440,1920]) {
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if(width===390 || width===1440) await page.screenshot({path:`test-results/debt-history-${width}.png`,fullPage:true});
    }
    expect(errors).toEqual([]);
  } finally {await db.end();}
});
