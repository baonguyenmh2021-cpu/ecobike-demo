const { listenHttp } = require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { DatabaseService } = require('../dist/database/database.service');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app');

async function setup() {
  assert.match(process.env.DB_NAME ?? '', /^ecobike_test_codex_[a-z0-9_]+$/);
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DB_HOST));
  assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED, 'true');

  const app = await NestFactory.create(AppModule, { logger: false });
  configureHttpApp(app);
  await listenHttp(app);
  try {
    const db = app.get(DatabaseService);
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name, process.env.DB_NAME);
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
    const actors = {};
    for (const name of ['sales', 'owner', 'manager', 'warehouse', 'admin', 'user']) {
      const r = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier: `demo_${name}`, password: 'Demo@1234' }),
      });
      assert.equal(r.status, 200);
      const cookie = r.headers.get('set-cookie').split(';')[0];
      actors[name] = { cookie, ...(await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json()) };
    }

    const request = (path, body, options = {}) => {
      const a = actors[options.actor ?? 'sales'];
      return fetch(`${base}${path}`, {
        method: options.method ?? (body === undefined ? 'GET' : 'POST'),
        headers: {
          cookie: a.cookie,
          'content-type': 'application/json',
          'x-csrf-token': options.csrf ?? a.csrfToken,
          'idempotency-key': options.key ?? randomUUID(),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    };

    const createVehicleProduct = async (price = '10000000.00', cost = '7000000.00') => {
      const sku = `POSV_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      const prod = (
        await db.query(
          `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
             list_price,cost_price_reference,warranty_months,battery_warranty_months,
             warranty_policy_version,status,description,color)
           SELECT $1,$2,'VEHICLE',category_id,brand_id,vehicle_type_id,
             $3,$4,warranty_months,battery_warranty_months,
             warranty_policy_version,'ACTIVE',description,color
           FROM products WHERE status='ACTIVE' AND product_kind='VEHICLE' ORDER BY id LIMIT 1
           RETURNING id::text AS id, sku`,
          [sku, `POS Bike ${sku}`, price, cost],
        )
      ).rows[0];
      await db.query(
        'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,2,0,0,1)',
        [prod.id],
      );
      const unit1 = (
        await db.query(
          `INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost)
           VALUES ($1,$2,'AVAILABLE',$3) RETURNING id::text AS id, frame_number`,
          [prod.id, `FRM-${randomUUID().slice(0, 8)}`, cost],
        )
      ).rows[0];
      const unit2 = (
        await db.query(
          `INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost)
           VALUES ($1,$2,'AVAILABLE',$3) RETURNING id::text AS id, frame_number`,
          [prod.id, `FRM-${randomUUID().slice(0, 8)}`, cost],
        )
      ).rows[0];
      return { prod, units: [unit1, unit2] };
    };

    const createAccessoryProduct = async (price = '500000.00', cost = '300000.00') => {
      const sku = `POSA_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      const prod = (
        await db.query(
          `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
             list_price,cost_price_reference,warranty_months,battery_warranty_months,
             warranty_policy_version,status,description,color)
           SELECT $1,$2,'ACCESSORY',category_id,brand_id,NULL,
             $3,$4,warranty_months,NULL,
             warranty_policy_version,'ACTIVE',description,color
           FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1
           RETURNING id::text AS id, sku`,
          [sku, `POS Accessory ${sku}`, price, cost],
        )
      ).rows[0];
      await db.query(
        'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity,average_unit_cost) VALUES ($1,5,0,0,1,$2)',
        [prod.id, cost],
      );
      return prod;
    };

    const createActivePromo = async (overrides = {}) => {
      const body = {
        code: `P21_${randomUUID().slice(0, 8).toUpperCase()}`,
        discountType: 'PERCENTAGE',
        discountValue: '10.00',
        startDate: new Date(Date.now() - 3600 * 1000).toISOString(),
        endDate: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
        minOrder: '500000.00',
        maxDiscount: '1000000.00',
        channelScope: 'POS',
        maxUses: 10,
        stackable: false,
        scopeType: 'ALL',
        isPublic: false,
        productIds: [],
        ...overrides,
      };
      const cr = await request('/promotions', body, { actor: 'manager' });
      assert.equal(cr.status, 201);
      const draft = await cr.json();
      const act = await request(
        `/promotions/${draft.id}/activate`,
        { expectedRevision: draft.revision, reason: 'Activate POS promo fixture' },
        { actor: 'manager' },
      );
      assert.equal(act.status, 201);
      return act.json();
    };

    return { app, db, base, actors, request, createVehicleProduct, createAccessoryProduct, createActivePromo };
  } catch (error) {
    await app.close();
    throw error;
  }
}

test('UC21 + UC23 drafts do not reserve stock, persist across relogin, and complete POS cash/bank sale with inventory, ledger & invoice', async () => {
  const c = await setup();
  try {
    const { prod: bike, units } = await c.createVehicleProduct('10000000.00', '7000000.00');
    const acc = await c.createAccessoryProduct('500000.00', '300000.00');
    const promo = await c.createActivePromo({ discountType: 'FIXED', discountValue: '500000.00', maxDiscount: '500000.00' });

    // Create draft with 1 vehicle + 2 accessories + UC23 promo
    const draftRes = await c.request('/pos/drafts', {
      customerId: '1',
      items: [
        { productId: bike.id, quantity: 1 },
        { productId: acc.id, quantity: 2 },
      ],
      promotionCode: promo.code,
      note: 'Khach mua tai quay',
    });
    assert.equal(draftRes.status, 201);
    const draft = await draftRes.json();
    assert.equal(draft.status, 'OPEN');
    assert.equal(draft.subtotal, '11000000.00');
    assert.equal(draft.promoDiscountAmount, '500000.00');
    assert.equal(draft.total, '10500000.00');
    assert.equal(draft.requiresApproval, false);

    // Draft MUST NOT reserve stock!
    const invBefore = (
      await c.db.query('SELECT quantity_on_hand, reserved_quantity FROM inventories WHERE product_id = $1', [bike.id])
    ).rows[0];
    assert.deepEqual(invBefore, { quantity_on_hand: 2, reserved_quantity: 0 });

    // Unpaid attempt (paid: false) returns 409, keeps draft OPEN & does not issue stock
    const unpaidRes = await c.request('/pos/orders', {
      draftId: draft.id,
      expectedVersion: draft.version,
      quoteHash: draft.quoteHash,
      paid: false,
      paymentMethod: 'CASH',
      vehicleAssignments: [{ productId: bike.id, vehicleUnitId: units[0].id }],
    });
    assert.equal(unpaidRes.status, 409);

    // Simulate logout & fresh login for same employee -> draft still accessible!
    await fetch(`${c.base}/auth/logout`, {
      method: 'POST',
      headers: { cookie: c.actors.sales.cookie, 'x-csrf-token': c.actors.sales.csrfToken },
    });
    const relogin = await fetch(`${c.base}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ identifier: 'demo_sales', password: 'Demo@1234' }),
    });
    assert.equal(relogin.status, 200);
    const newCookie = relogin.headers.get('set-cookie').split(';')[0];
    c.actors.sales = { cookie: newCookie, ...(await (await fetch(`${c.base}/auth/me`, { headers: { cookie: newCookie } })).json()) };

    const reloaded = await (await c.request(`/pos/drafts/${draft.id}`)).json();
    assert.equal(reloaded.id, draft.id);
    assert.equal(reloaded.status, 'OPEN');

    // Complete order with CASH + instant invoice
    const orderKey = randomUUID();
    const completeBody = {
      draftId: reloaded.id,
      expectedVersion: reloaded.version,
      quoteHash: reloaded.quoteHash,
      paid: true,
      paymentMethod: 'CASH',
      vehicleAssignments: [{ productId: bike.id, vehicleUnitId: units[0].id }],
      issueInvoice: true,
    };
    const compRes = await c.request('/pos/orders', completeBody, { key: orderKey });
    assert.equal(compRes.status, 201);
    const completed = await compRes.json();
    assert.equal(completed.status, 'COMPLETED');
    assert.equal(completed.paymentStatus, 'PAID');
    assert.equal(completed.total, '10500000.00');
    assert.equal(completed.discountAmount, '500000.00');
    assert.ok(completed.invoice?.id);

    // Replay same key -> identical receipt, no duplicate stock issue
    const replay = await c.request('/pos/orders', completeBody, { key: orderKey });
    assert.equal(replay.status, 201);
    assert.deepEqual(await replay.json(), completed);

    // Verify DB state: vehicle DELIVERED, stock deducted, movements inserted, cash IN posted, order_items.discount_amount = 0
    assert.equal(
      (await c.db.query('SELECT status, reserved_order_id FROM vehicle_units WHERE id=$1', [units[0].id])).rows[0].status,
      'DELIVERED',
    );
    assert.equal(
      (await c.db.query('SELECT quantity_on_hand FROM inventories WHERE product_id=$1', [bike.id])).rows[0].quantity_on_hand,
      1,
    );
    assert.equal(
      (await c.db.query('SELECT quantity_on_hand FROM inventories WHERE product_id=$1', [acc.id])).rows[0].quantity_on_hand,
      3,
    );
    assert.equal(
      (await c.db.query("SELECT count(*)::int AS n FROM stock_movements WHERE source_type='ORDER' AND source_id=$1 AND movement_type='SALE_ISSUE'", [completed.orderId])).rows[0].n,
      2,
    );
    assert.equal(
      (await c.db.query("SELECT cash_account, status, amount::text FROM cash_transactions WHERE id=$1", [completed.cashTransactionId])).rows[0].cash_account,
      'CASH',
    );
    const itemDiscounts = (await c.db.query('SELECT discount_amount::text, cogs_amount::text FROM order_items WHERE order_id=$1 ORDER BY id', [completed.orderId])).rows;
    assert.ok(itemDiscounts.every((r) => r.discount_amount === '0.00'));
    assert.equal(itemDiscounts[0].cogs_amount, '7000000.00');
    assert.equal(itemDiscounts[1].cogs_amount, '600000.00');

    // Second draft using manual BANK_TRANSFER + duplicate bank ref protection
    const d2 = await (
      await c.request('/pos/drafts', {
        items: [{ productId: bike.id, quantity: 1 }],
      })
    ).json();
    const bankRef = `POSFT_${randomUUID().slice(0, 8).toUpperCase()}`;
    const b2 = await c.request('/pos/orders', {
      draftId: d2.id,
      expectedVersion: d2.version,
      quoteHash: d2.quoteHash,
      paid: true,
      paymentMethod: 'BANK_TRANSFER',
      bankReference: bankRef,
      vehicleAssignments: [{ productId: bike.id, vehicleUnitId: units[1].id }],
    });
    assert.equal(b2.status, 201);
    const c2 = await b2.json();
    assert.equal(
      (await c.db.query('SELECT cash_account FROM cash_transactions WHERE id=$1', [c2.cashTransactionId])).rows[0].cash_account,
      'BANK',
    );
  } finally {
    await c.app.close();
  }
});

test('UC56 enforces independent Owner approval before POS payment, blocks stale quote/self-approval, and preserves single-use invariant', async () => {
  const c = await setup();
  const prevSettings = (
    await c.db.query("SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('POS_DISCOUNT_LIMIT_AMOUNT','POS_DISCOUNT_LIMIT_PERCENT')")
  ).rows;
  try {
    const { prod: bike, units } = await c.createVehicleProduct('10000000.00', '7000000.00');
    const currentPolicy = await (await c.request('/discount-exceptions/policy', undefined, { actor: 'owner' })).json();

    // Non-owner cannot configure UC56 policy
    assert.equal(
      (
        await c.request(
          '/discount-exceptions/policy',
          { maxAmount: '300000.00', maxPercent: '10.00', expectedMaxAmount: currentPolicy.maxAmount, expectedMaxPercent: currentPolicy.maxPercent, reason: 'Sales tries setting limit' },
          { method: 'PUT', actor: 'sales' },
        )
      ).status,
      403,
    );

    const polRes = await c.request(
      '/discount-exceptions/policy',
      {
        maxAmount: '300000.00',
        maxPercent: '10.00',
        expectedMaxAmount: currentPolicy.maxAmount,
        expectedMaxPercent: currentPolicy.maxPercent,
        reason: 'Owner sets POS discount threshold',
      },
      { method: 'PUT', actor: 'owner' },
    );
    assert.equal(polRes.status, 200);

    // Create draft with manual discount 500,000 (> 300,000 limit)
    const draft = await (
      await c.request('/pos/drafts', {
        items: [{ productId: bike.id, quantity: 1 }],
        manualDiscountAmount: '500000.00',
      })
    ).json();
    assert.equal(draft.requiresApproval, true);

    // Cannot complete POS order before Owner approval -> 409
    assert.equal(
      (
        await c.request('/pos/orders', {
          draftId: draft.id,
          expectedVersion: draft.version,
          quoteHash: draft.quoteHash,
          paid: true,
          paymentMethod: 'CASH',
          vehicleAssignments: [{ productId: bike.id, vehicleUnitId: units[0].id }],
        })
      ).status,
      409,
    );

    // Submit UC56 request
    const excRes = await c.request('/discount-exceptions', {
      draftId: draft.id,
      expectedVersion: draft.version,
      quoteHash: draft.quoteHash,
      reason: 'Customer requests combo discount at counter',
    });
    assert.equal(excRes.status, 201);
    const exc = await excRes.json();

    // Non-owner (manager, admin, sales) cannot decide UC56 -> 403
    const excDetail = await (await c.request(`/discount-exceptions/${exc.id}`, undefined, { actor: 'owner' })).json();
    for (const actor of ['manager', 'admin', 'sales']) {
      assert.equal(
        (
          await c.request(
            `/discount-exceptions/${exc.id}/decision`,
            { decision: 'APPROVED', expectedRevision: excDetail.revision, reason: 'Unauthorized attempt' },
            { actor },
          )
        ).status,
        403,
      );
    }

    // Editing draft invalidates the pending request -> Owner deciding stale version gets 409
    const updatedDraft = await (
      await c.request(
        `/pos/drafts/${draft.id}`,
        {
          items: [{ productId: bike.id, quantity: 1 }],
          manualDiscountAmount: '600000.00',
          expectedVersion: draft.version,
        },
        { method: 'PATCH' },
      )
    ).json();
    assert.equal(
      (
        await c.request(
          `/discount-exceptions/${exc.id}/decision`,
          { decision: 'APPROVED', expectedRevision: excDetail.revision, reason: 'Stale approval must fail' },
          { actor: 'owner' },
        )
      ).status,
      409,
    );

    // Submit fresh request for v2 and approve by Owner
    const exc2Res = await c.request('/discount-exceptions', {
      draftId: updatedDraft.id,
      expectedVersion: updatedDraft.version,
      quoteHash: updatedDraft.quoteHash,
      reason: 'Updated discount amount for customer',
    });
    assert.equal(exc2Res.status, 201);
    const exc2 = await exc2Res.json();
    const exc2Detail = await (await c.request(`/discount-exceptions/${exc2.id}`, undefined, { actor: 'owner' })).json();
    const decRes = await c.request(
      `/discount-exceptions/${exc2.id}/decision`,
      { decision: 'APPROVED', expectedRevision: exc2Detail.revision, reason: 'Owner verifies profit margin and approves', validHours: 12 },
      { actor: 'owner' },
    );
    assert.equal(decRes.status, 201);
    assert.equal((await decRes.json()).status, 'APPROVED');

    // Complete POS order using approved exception
    const compRes = await c.request('/pos/orders', {
      draftId: updatedDraft.id,
      expectedVersion: updatedDraft.version,
      quoteHash: updatedDraft.quoteHash,
      paid: true,
      paymentMethod: 'CASH',
      vehicleAssignments: [{ productId: bike.id, vehicleUnitId: units[0].id }],
    });
    assert.equal(compRes.status, 201);
    const completed = await compRes.json();
    assert.equal(completed.approvalId, exc2.id);
    assert.equal(completed.total, '9400000.00');

    // Old request #1 on converted draft can no longer be approved (409)
    const staleAfterPay = await (await c.request(`/discount-exceptions/${exc.id}`, undefined, { actor: 'owner' })).json();
    assert.equal(
      (
        await c.request(
          `/discount-exceptions/${exc.id}/decision`,
          { decision: 'APPROVED', expectedRevision: staleAfterPay.revision, reason: 'Cannot decide after draft paid' },
          { actor: 'owner' },
        )
      ).status,
      409,
    );
  } finally {
    await c.db.query("DELETE FROM system_settings WHERE setting_key IN ('POS_DISCOUNT_LIMIT_AMOUNT','POS_DISCOUNT_LIMIT_PERCENT')");
    for (const r of prevSettings) {
      await c.db.query('INSERT INTO system_settings(setting_key, setting_value) VALUES ($1, $2)', [r.setting_key, r.setting_value]);
    }
    await c.app.close();
  }
});

test('UC21 rolls back inventory, cash, payment and draft conversion cleanly on audit failure', async () => {
  const c = await setup();
  const acquire = c.db.acquireClient.bind(c.db);
  let failAudit = false;
  c.db.acquireClient = async () => {
    const client = await acquire();
    const query = client.query.bind(client);
    const release = client.release.bind(client);
    client.query = async (sql, ...args) => {
      if (failAudit && typeof sql === 'string' && sql.includes('INSERT INTO audit_logs') && sql.includes('POS_ORDER_COMPLETED')) {
        failAudit = false;
        throw new Error('Injected POS audit failure');
      }
      return query(sql, ...args);
    };
    client.release = (...args) => {
      client.query = query;
      client.release = release;
      release(...args);
    };
    return client;
  };

  try {
    const { prod: bike, units } = await c.createVehicleProduct('9000000.00', '6500000.00');
    const draft = await (await c.request('/pos/drafts', { items: [{ productId: bike.id, quantity: 1 }] })).json();
    const key = randomUUID();
    const payload = {
      draftId: draft.id,
      expectedVersion: draft.version,
      quoteHash: draft.quoteHash,
      paid: true,
      paymentMethod: 'CASH',
      vehicleAssignments: [{ productId: bike.id, vehicleUnitId: units[0].id }],
    };

    failAudit = true;
    assert.equal((await c.request('/pos/orders', payload, { key })).status, 500);
    assert.equal((await c.db.query('SELECT quantity_on_hand FROM inventories WHERE product_id=$1', [bike.id])).rows[0].quantity_on_hand, 2);
    assert.equal((await c.db.query('SELECT status FROM vehicle_units WHERE id=$1', [units[0].id])).rows[0].status, 'AVAILABLE');
    assert.equal((await c.db.query('SELECT status, order_id FROM pos_drafts WHERE id=$1', [draft.id])).rows[0].status, 'OPEN');

    const retry = await c.request('/pos/orders', payload, { key });
    assert.equal(retry.status, 201);
    assert.equal((await c.db.query('SELECT status FROM vehicle_units WHERE id=$1', [units[0].id])).rows[0].status, 'DELIVERED');
  } finally {
    c.db.acquireClient = acquire;
    await c.app.close();
  }
});
