const { listenHttp } = require('./helpers/listen-http.cjs');
require('reflect-metadata');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { DatabaseService } = require('../dist/database/database.service');
const { configureHttpApp } = require('../dist/common/bootstrap/configure-http-app');
const { notificationText } = require('../dist/modules/auth/otp-crypto');

async function setup() {
  assert.match(process.env.DB_NAME ?? '', /^ecobike_test_codex_[a-z0-9_]+$/);
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DB_HOST));
  assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED, 'true');

  const app = await NestFactory.create(AppModule, { logger: false });
  configureHttpApp(app);
  await listenHttp(app);

  try {
    const db = app.get(DatabaseService);
    assert.equal(
      (await db.query('SELECT current_database() AS name')).rows[0].name,
      process.env.DB_NAME,
    );
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
    const actors = {};
    for (const name of ['sales', 'warehouse', 'tech', 'owner', 'user']) {
      const r = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier: `demo_${name}`, password: 'Demo@1234' }),
      });
      assert.equal(r.status, 200);
      const cookie = r.headers.get('set-cookie').split(';')[0];
      actors[name] = {
        cookie,
        ...(await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json()),
      };
    }

    const request = (path, body, options = {}) => {
      const a = options.actor ? actors[options.actor] : null;
      return fetch(`${base}${path}`, {
        method: options.method ?? (body === undefined ? 'GET' : 'POST'),
        headers: {
          ...(a ? { cookie: a.cookie } : {}),
          'content-type': 'application/json',
          ...(options.csrf ?? a?.csrfToken ? { 'x-csrf-token': options.csrf ?? a.csrfToken } : {}),
          ...(options.key !== false ? { 'idempotency-key': options.key ?? randomUUID() } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    };

    const createVehicleWithSale = async () => {
      const sku = `REPV_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      const prod = (
        await db.query(
          `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
             list_price,cost_price_reference,warranty_months,battery_warranty_months,
             warranty_policy_version,status,description,color)
           SELECT $1,$2,'VEHICLE',category_id,brand_id,vehicle_type_id,
             11000000,7500000,warranty_months,battery_warranty_months,
             COALESCE(warranty_policy_version,'DEMO-V1'),'ACTIVE',description,color
           FROM products WHERE status='ACTIVE' AND product_kind='VEHICLE' ORDER BY id LIMIT 1
           RETURNING id::text AS id, sku`,
          [sku, `Repair Bike ${sku}`],
        )
      ).rows[0];
      await db.query(
        'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,1,0,0,1)',
        [prod.id],
      );
      const unit = (
        await db.query(
          `INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost)
           VALUES ($1,$2,'AVAILABLE',7500000) RETURNING id::text AS id, frame_number`,
          [prod.id, `REPFRM-${randomUUID().slice(0, 8).toUpperCase()}`],
        )
      ).rows[0];
      await db.query(
        `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
           source_type,source_id,operation_key,actor_id)
         VALUES ($1,$2,'PURCHASE_RECEIPT',1,7500000,'TEST_FIXTURE',$3,$4,$5)`,
        [prod.id, unit.id, prod.id, `repv-init:${prod.id}`, actors.warehouse.user.id],
      );
      const custId = (
        await db.query(
          "SELECT c.id::text AS id FROM customers c JOIN users u ON u.id = c.user_id WHERE u.username = 'demo_user'",
        )
      ).rows[0].id;
      const draftRes = await request(
        '/pos/drafts',
        { customerId: custId, items: [{ productId: prod.id, quantity: 1 }], manualDiscountAmount: '0.00' },
        { actor: 'sales' },
      );
      assert.equal(draftRes.status, 201);
      const draft = await draftRes.json();
      const checkoutRes = await request(
        '/pos/orders',
        {
          draftId: draft.id,
          expectedVersion: draft.version,
          quoteHash: draft.quoteHash,
          paymentMethod: 'CASH',
          paid: true,
          issueInvoice: true,
          vehicleAssignments: [{ productId: prod.id, vehicleUnitId: unit.id }],
        },
        { actor: 'sales' },
      );
      assert.equal(checkoutRes.status, 201);
      return { prod, unit, custId };
    };

    const createAccessoryPart = async (qty = 5, cost = '120000.00', minQty = 2) => {
      const sku = `REPP_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      const prod = (
        await db.query(
          `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
             list_price,cost_price_reference,status,description,color)
           SELECT $1,$2,'ACCESSORY',category_id,brand_id,NULL,
             200000,$3,'ACTIVE',description,color
           FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1
           RETURNING id::text AS id, sku`,
          [sku, `Part ${sku}`, cost],
        )
      ).rows[0];
      await db.query(
        `INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,
           average_unit_cost,min_quantity) VALUES ($1,$2,0,0,$3,$4)`,
        [prod.id, qty, cost, minQty],
      );
      await db.query(
        `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
           source_type,source_id,operation_key,actor_id)
         VALUES ($1,NULL,'PURCHASE_RECEIPT',$2,$3,'TEST_FIXTURE',$4,$5,$6)`,
        [prod.id, qty, cost, prod.id, `repp-init:${prod.id}`, actors.warehouse.user.id],
      );
      return prod;
    };

    return { app, db, base, actors, request, createVehicleWithSale, createAccessoryPart };
  } catch (err) {
    await app.close();
    throw err;
  }
}

test('UC35 paid repair enforces customer quote consent, version bump invalidates stale consent, and status skips fail', async () => {
  const ctx = await setup();
  try {
    const { prod: vehicleProd, unit } = await ctx.createVehicleWithSale();

    // Unauthenticated & wrong-role RBAC checks
    assert.equal((await ctx.request('/repairs', undefined, { method: 'GET', key: false })).status, 401);
    assert.equal((await ctx.request('/repairs', undefined, { actor: 'sales', method: 'GET' })).status, 403);
    assert.equal(
      (
        await ctx.request(
          '/repairs',
          { frameNumber: unit.frame_number, isWarranty: true, diagnosis: 'Thử mở bảo hành khống' },
          { actor: 'tech' },
        )
      ).status,
      409,
    );

    // Create paid repair ticket -> enters WAITING_APPROVAL
    const createKey = randomUUID();
    const cr = await ctx.request(
      '/repairs',
      {
        frameNumber: unit.frame_number,
        isWarranty: false,
        diagnosis: 'Thay bộ điều khiển tay ga bị đứt dây ngoài bảo hành',
        quotedCost: '250000.00',
      },
      { actor: 'tech', key: createKey },
    );
    assert.equal(cr.status, 201);
    const ticket = await cr.json();
    assert.equal(ticket.status, 'WAITING_APPROVAL');
    assert.equal(ticket.quoteVersion, 1);

    // Replay same key succeeds idempotently; changed payload returns 409
    const replay = await ctx.request(
      '/repairs',
      {
        frameNumber: unit.frame_number,
        isWarranty: false,
        diagnosis: 'Thay bộ điều khiển tay ga bị đứt dây ngoài bảo hành',
        quotedCost: '250000.00',
      },
      { actor: 'tech', key: createKey },
    );
    assert.equal(replay.status, 201);
    assert.equal((await replay.json()).id, ticket.id);
    assert.equal(
      (
        await ctx.request(
          '/repairs',
          {
            frameNumber: unit.frame_number,
            isWarranty: false,
            diagnosis: 'Khác chẩn đoán',
            quotedCost: '250000.00',
          },
          { actor: 'tech', key: createKey },
        )
      ).status,
      409,
    );

    // Paid repair without customer consent CANNOT start work or issue parts (ck_repair_tickets_1)
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/status`,
          { status: 'IN_PROGRESS' },
          { actor: 'tech', method: 'PATCH' },
        )
      ).status,
      409,
    );

    const part = await ctx.createAccessoryPart(4, '100000.00', 1);
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/parts`,
          { productId: part.id, quantity: 1 },
          { actor: 'tech' },
        )
      ).status,
      409,
    );

    // Re-quote bumps quote_version -> v2 and triggers encrypted customer notification
    const quote2 = await ctx.request(
      `/repairs/${ticket.id}/quote`,
      { quotedCost: '380000.00', diagnosis: 'Cần thay cả cụm tay ga và giắc nối' },
      { actor: 'tech' },
    );
    assert.equal(quote2.status, 201);
    const q2Json = await quote2.json();
    assert.equal(q2Json.quoteVersion, 2);

    const quoteNotif = (
      await ctx.db.query(
        "SELECT body FROM notifications WHERE event_key = $1",
        [`repair-quote:${ticket.id}:v2`],
      )
    ).rows[0];
    assert.ok(quoteNotif);
    assert.ok(notificationText(quoteNotif.body).includes('380000.00'));

    // Stale expectedQuoteVersion (1) consent is refused
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/consent`,
          { customerApprovalRef: 'ZALO-OLD', expectedQuoteVersion: 1 },
          { actor: 'tech' },
        )
      ).status,
      409,
    );

    // Consent on v2 succeeds
    const consentRes = await ctx.request(
      `/repairs/${ticket.id}/consent`,
      { customerApprovalRef: 'SMS-ACCEPT-V2', expectedQuoteVersion: 2 },
      { actor: 'tech' },
    );
    assert.equal(consentRes.status, 201);
    assert.equal((await consentRes.json()).approvedQuoteVersion, 2);

    // Cannot skip from WAITING_APPROVAL directly to QC_DONE or READY
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/status`,
          { status: 'QC_DONE' },
          { actor: 'tech', method: 'PATCH' },
        )
      ).status,
      409,
    );

    // Start IN_PROGRESS cleanly
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/status`,
          { status: 'IN_PROGRESS' },
          { actor: 'tech', method: 'PATCH' },
        )
      ).status,
      200,
    );

    // Trying to issue VEHICLE SKU as spare part fails
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/parts`,
          { productId: vehicleProd.id, quantity: 1 },
          { actor: 'tech' },
        )
      ).status,
      409,
    );
  } finally {
    await ctx.app.close();
  }
});

test('UC35 -> UC36 -> UC37 links warranty claim, tracks issue/return ledger & immutable progress timeline', async () => {
  const ctx = await setup();
  try {
    const { prod: vehicleProd, unit } = await ctx.createVehicleWithSale();
    const part = await ctx.createAccessoryPart(5, '150000.00', 2);

    // Submit & assess ELIGIBLE UC33/UC34 warranty request
    const wrRes = await ctx.request(
      '/warranty-requests',
      { frameNumber: unit.frame_number, description: 'Bộ sạc và công tắc bị chập điện khi vận hành' },
      { actor: 'user' },
    );
    assert.equal(wrRes.status, 201);
    const wr = await wrRes.json();

    assert.equal(
      (
        await ctx.request(
          `/warranty-requests/${wr.id}/receive`,
          { verified: true, frameNumber: unit.frame_number, condition: 'Xe còn tem bảo hành nguyên vẹn' },
          { actor: 'tech' },
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await ctx.request(
          `/warranty-requests/${wr.id}/assessment`,
          {
            eligible: true,
            componentScope: 'VEHICLE',
            evidence: 'Kiểm tra bo mạch điều khiển lỗi nhà sản xuất',
            reason: 'Đủ điều kiện bảo hành theo chính sách',
          },
          { actor: 'tech', method: 'PATCH' },
        )
      ).status,
      200,
    );

    // Create warranty repair linked to warrantyRequestId -> enters IN_PROGRESS automatically
    const repRes = await ctx.request(
      '/repairs',
      {
        warrantyRequestId: wr.id,
        isWarranty: true,
        diagnosis: 'Thay bo mạch điều khiển mới trong bảo hành',
      },
      { actor: 'tech' },
    );
    assert.equal(repRes.status, 201);
    const ticket = await repRes.json();
    assert.equal(ticket.status, 'IN_PROGRESS');
    assert.equal(ticket.warrantyRequestId, wr.id);

    // Issue 4 qty when 5 available (stock drops to 1, below min_quantity 2 -> triggers low stock notification)
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/parts`,
          { productId: part.id, quantity: 99 },
          { actor: 'tech' },
        )
      ).status,
      409,
    );

    const issueRes = await ctx.request(
      `/repairs/${ticket.id}/parts`,
      { productId: part.id, quantity: 4, chargeParty: 'STORE' },
      { actor: 'tech' },
    );
    assert.equal(issueRes.status, 201);
    const issueJson = await issueRes.json();
    assert.equal(issueJson.ticketTotalCost, '600000.00');

    // Return excess 10 fails (409), valid return 1 restores inventory 1 -> 2 & ledger sums cleanly
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/parts/return`,
          { productId: part.id, quantity: 10 },
          { actor: 'tech' },
        )
      ).status,
      409,
    );

    const retRes = await ctx.request(
      `/repairs/${ticket.id}/parts/return`,
      { productId: part.id, quantity: 1, note: 'Thừa 1 phụ tùng chưa dùng đến' },
      { actor: 'tech' },
    );
    assert.equal(retRes.status, 201);
    const retJson = await retRes.json();
    assert.equal(retJson.netRemainingAfterReturn, 3);
    assert.equal(retJson.ticketTotalCost, '450000.00');

    const ledgerBalance = (
      await ctx.db.query(
        `SELECT i.quantity_on_hand,
                COALESCE(SUM(sm.signed_qty), 0)::int AS ledger_sum
         FROM inventories i
         JOIN stock_movements sm ON sm.product_id = i.product_id
         WHERE i.product_id = $1
         GROUP BY i.quantity_on_hand`,
        [part.id],
      )
    ).rows[0];
    assert.equal(ledgerBalance.quantity_on_hand, 2);
    assert.equal(ledgerBalance.ledger_sum, 2, 'Stock ledger sum must match inventory on hand');

    // Verify vehicle inventory was NOT mutated by warranty repair
    const vehicleInv = (
      await ctx.db.query('SELECT quantity_on_hand FROM inventories WHERE product_id = $1', [vehicleProd.id])
    ).rows[0];
    assert.equal(vehicleInv.quantity_on_hand, 0);

    // UC37: Empty note rejected (400), append serial swap log + advance QC_DONE -> READY -> DELIVERED
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/progress`,
          { status: 'IN_PROGRESS', note: '' },
          { actor: 'tech' },
        )
      ).status,
      400,
    );

    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/progress`,
          {
            status: 'IN_PROGRESS',
            note: 'Đã thay bo mạch điều khiển chính hãng',
            oldComponentSerial: 'CTRL-OLD-101',
            newComponentSerial: 'CTRL-NEW-202',
          },
          { actor: 'tech' },
        )
      ).status,
      201,
    );

    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/progress`,
          { status: 'QC_DONE', note: 'Chạy thử kiểm tra QC đạt thông số' },
          { actor: 'tech' },
        )
      ).status,
      201,
    );

    const readyProg = await ctx.request(
      `/repairs/${ticket.id}/progress`,
      { status: 'READY', note: 'Đã vệ sinh và đặt tại khu vực giao xe' },
      { actor: 'tech' },
    );
    assert.equal(readyProg.status, 201);
    const readyJson = await readyProg.json();

    const readyNotif = (
      await ctx.db.query('SELECT title FROM notifications WHERE event_key = $1', [
        `repair-ready:${ticket.id}:${readyJson.progressId}`,
      ])
    ).rows[0];
    assert.ok(readyNotif, 'READY progress update must queue customer notification');

    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/status`,
          { status: 'DELIVERED', note: 'Khách đã ký nhận lại xe' },
          { actor: 'tech', method: 'PATCH' },
        )
      ).status,
      200,
    );

    const progList = await (
      await ctx.request(`/repairs/${ticket.id}/progress`, undefined, { actor: 'tech', method: 'GET' })
    ).json();
    assert.equal(progList.currentStatus, 'DELIVERED');
    assert.ok(progList.progress.some((p) => p.oldComponentSerial === 'CTRL-OLD-101' && p.newComponentSerial === 'CTRL-NEW-202'));

    // Public UC18 lookup exposes non-cost repair timeline on vehicle
    const pubRes = await ctx.request(
      `/warranties/lookup?frameNumber=${encodeURIComponent(unit.frame_number)}`,
      undefined,
      { actor: 'user', method: 'GET' },
    );
    assert.equal(pubRes.status, 200);
    const pubJson = await pubRes.json();
    assert.ok(pubJson.repairTickets.some((rt) => rt.code === ticket.code && rt.status === 'DELIVERED'));
  } finally {
    await ctx.app.close();
  }
});
