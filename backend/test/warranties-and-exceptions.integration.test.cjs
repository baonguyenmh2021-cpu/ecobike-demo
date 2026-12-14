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
    for (const name of ['sales', 'manager', 'warehouse', 'tech', 'accountant', 'owner', 'user']) {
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
          ...(options.cookie ? { cookie: options.cookie } : {}),
          'content-type': 'application/json',
          ...(options.csrf ?? a?.csrfToken ? { 'x-csrf-token': options.csrf ?? a.csrfToken } : {}),
          ...(options.key !== false ? { 'idempotency-key': options.key ?? randomUUID() } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    };

    const createVehicleProduct = async (opts = {}) => {
      const price = opts.price ?? '10000000.00';
      const cost = opts.cost ?? '7000000.00';
      const withPolicy = opts.withPolicy ?? true;
      const sku = `WARV_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      const prod = (
        await db.query(
          `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
             list_price,cost_price_reference,warranty_months,battery_warranty_months,
             warranty_policy_version,status,description,color)
           SELECT $1,$2,'VEHICLE',category_id,brand_id,vehicle_type_id,
             $3,$4,
             CASE WHEN $5::boolean THEN warranty_months ELSE NULL END,
             CASE WHEN $5::boolean THEN battery_warranty_months ELSE NULL END,
             CASE WHEN $5::boolean THEN COALESCE(warranty_policy_version, 'DEMO-V1') ELSE NULL END,
             'ACTIVE',description,color
           FROM products WHERE status='ACTIVE' AND product_kind='VEHICLE' ORDER BY id LIMIT 1
           RETURNING id::text AS id, sku, warranty_policy_version`,
          [sku, `Warranty Bike ${sku}`, price, cost, withPolicy],
        )
      ).rows[0];
      await db.query(
        'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,1,0,0,1)',
        [prod.id],
      );
      const unit = (
        await db.query(
          `INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost)
           VALUES ($1,$2,'AVAILABLE',$3) RETURNING id::text AS id, frame_number`,
          [prod.id, opts.frameNumber ?? `WARFRM-${randomUUID().slice(0, 8).toUpperCase()}`, cost],
        )
      ).rows[0];
      await db.query(
        `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
           source_type,source_id,operation_key,actor_id)
         VALUES ($1,$2,'PURCHASE_RECEIPT',1,$3,'TEST_FIXTURE',$4,$5,$6)`,
        [prod.id, unit.id, cost, prod.id, `war-init:${prod.id}`, actors.warehouse.user.id],
      );
      return { prod, unit };
    };

    const checkoutPosOrder = async ({ customerId = null, productId, vehicleUnitId }) => {
      const draftRes = await request(
        '/pos/drafts',
        { customerId, items: [{ productId, quantity: 1 }], manualDiscountAmount: '0.00' },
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
          vehicleAssignments: [{ productId, vehicleUnitId }],
        },
        { actor: 'sales' },
      );
      assert.equal(checkoutRes.status, 201);
      const checkout = await checkoutRes.json();
      const itemRow = (
        await db.query('SELECT id::text AS id FROM order_items WHERE order_id = $1 AND product_id = $2', [
          checkout.orderId,
          productId,
        ])
      ).rows[0];
      return { ...checkout, orderItemId: itemRow.id };
    };

    return { app, db, base, actors, request, createVehicleProduct, checkoutPosOrder };
  } catch (err) {
    await app.close();
    throw err;
  }
}

test('Warranty activation on POS & online delivery + preserves NULL legacy policy orders', async () => {
  const ctx = await setup();
  try {
    const cust = (
      await ctx.db.query(
        "SELECT c.id::text AS id FROM customers c JOIN users u ON u.id = c.user_id WHERE u.username = 'demo_user'",
      )
    ).rows[0];

    // 1. POS vehicle sale with active warranty policy activates warranties row cleanly
    const { prod: posProd, unit: posUnit } = await ctx.createVehicleProduct({ withPolicy: true });
    const posOrder = await ctx.checkoutPosOrder({
      customerId: cust.id,
      productId: posProd.id,
      vehicleUnitId: posUnit.id,
    });
    const posWarranty = (
      await ctx.db.query(
        'SELECT id::text AS id, policy_version, status, end_date::text AS end_date FROM warranties WHERE vehicle_unit_id = $1',
        [posUnit.id],
      )
    ).rows[0];
    assert.ok(posWarranty, 'POS completion must activate warranties row');
    assert.equal(posWarranty.policy_version, posProd.warranty_policy_version);
    assert.equal(posWarranty.status, 'ACTIVE');

    // 2. POS vehicle sale without policy_version (legacy/unpolicy SKU) skips cleanly without failure
    const { prod: nullProd, unit: nullUnit } = await ctx.createVehicleProduct({ withPolicy: false });
    await ctx.checkoutPosOrder({
      customerId: cust.id,
      productId: nullProd.id,
      vehicleUnitId: nullUnit.id,
    });
    const nullWarranties = await ctx.db.query(
      'SELECT 1 FROM warranties WHERE vehicle_unit_id = $1',
      [nullUnit.id],
    );
    assert.equal(nullWarranties.rowCount, 0);

    // 3. Online order delivery triggers warranties activation inside shipping DELIVERED tx
    const { prod: dlvProd, unit: dlvUnit } = await ctx.createVehicleProduct({ withPolicy: true });
    const ordCode = `WDLV-${randomUUID().slice(0, 8).toUpperCase()}`;
    const onlineOrder = (
      await ctx.db.query(
        `INSERT INTO orders(code,channel,status,customer_id,receiver_name,receiver_phone,
           receiver_email,shipping_address,payment_status,subtotal,total_amount,placed_at,fulfillment_method)
         VALUES ($1,'ONLINE','CONFIRMED',$2,'Buyer Online','0900000011',
           'buyer.online@example.test','123 Street','PAID',10000000,10000000,now(),'DELIVERY')
         RETURNING id::text AS id`,
        [ordCode, cust.id],
      )
    ).rows[0].id;
    const onlineItem = (
      await ctx.db.query(
        `INSERT INTO order_items(order_id,product_id,quantity,unit_price,vehicle_unit_id,
           policy_version,sku_snapshot,name_snapshot)
         VALUES ($1,$2,1,10000000,NULL,$3,$4,'Online Vehicle')
         RETURNING id::text AS id`,
        [onlineOrder, dlvProd.id, dlvProd.warranty_policy_version, dlvProd.sku],
      )
    ).rows[0].id;
    const resRow = (
      await ctx.db.query(
        `INSERT INTO inventory_reservations(order_item_id,quantity,status,expires_at,operation_key)
         VALUES ($1,1,'HELD',now() + interval '1 hour',$2) RETURNING id::text AS id`,
        [onlineItem, randomUUID()],
      )
    ).rows[0].id;
    await ctx.db.query('UPDATE inventories SET reserved_quantity = 1 WHERE product_id = $1', [dlvProd.id]);
    await ctx.db.query(
      "UPDATE vehicle_units SET status = 'RESERVED', reserved_order_id = $2 WHERE id = $1",
      [dlvUnit.id, onlineOrder],
    );

    const issueRes = await ctx.request(
      `/inventory/reservations/${resRow}/issue`,
      { vehicleUnitId: dlvUnit.id },
      { actor: 'warehouse' },
    );
    assert.equal(issueRes.status, 201);

    const carrierId = (
      await ctx.db.query(
        "INSERT INTO carriers(name,status) VALUES ('Warranty Delivery Carrier','ACTIVE') RETURNING id::text AS id",
      )
    ).rows[0].id;
    const shipRes = await ctx.request(
      '/shipments',
      {
        shipmentType: 'OUTBOUND',
        sourceId: onlineOrder,
        carrierId,
        trackingCode: `TRK-${randomUUID().slice(0, 8)}`,
      },
      { actor: 'warehouse' },
    );
    assert.equal(shipRes.status, 201);
    const { shipmentId } = await shipRes.json();

    assert.equal(
      (
        await ctx.request(
          `/shipments/${shipmentId}`,
          { expectedStatus: 'PENDING', status: 'HANDED_OVER', proofUrl: 'https://proof.example.test/ho' },
          { actor: 'warehouse', method: 'PATCH' },
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await ctx.request(
          `/shipments/${shipmentId}`,
          { expectedStatus: 'HANDED_OVER', status: 'DELIVERED', proofUrl: 'https://proof.example.test/dlv' },
          { actor: 'warehouse', method: 'PATCH' },
        )
      ).status,
      200,
    );

    const dlvWarranty = (
      await ctx.db.query(
        'SELECT policy_version, status FROM warranties WHERE vehicle_unit_id = $1',
        [dlvUnit.id],
      )
    ).rows[0];
    assert.ok(dlvWarranty, 'Delivery completion must activate warranties row');
    assert.equal(dlvWarranty.policy_version, dlvProd.warranty_policy_version);
    assert.equal(dlvWarranty.status, 'ACTIVE');

    // Confirm activated POS order is visible in UC18 /warranties/my
    const myRes = await ctx.request('/warranties/my', undefined, { actor: 'user', method: 'GET' });
    assert.equal(myRes.status, 200);
    const myJson = await myRes.json();
    assert.ok(myJson.warranties.some((w) => w.id === posWarranty.id));
    assert.ok(posOrder.orderId);
  } finally {
    await ctx.app.close();
  }
});

test('UC18 guest challenge/verify rejects bare frame number and omits PII/cost fields', async () => {
  const ctx = await setup();
  try {
    const { prod, unit } = await ctx.createVehicleProduct({ withPolicy: true, frameNumber: `WARFRM-123456-${randomUUID().slice(0,8)}` });
    // Guest POS order with receiver_email via guest checkout record
    const guestCust = (
      await ctx.db.query(
        `INSERT INTO customers(full_name, phone, email, verified_contact_at, email_verified_at)
         VALUES ('Guest Warranty','0911222333','guest.warranty@example.test',now(),now())
         RETURNING id::text AS id`,
      )
    ).rows[0].id;
    const pos = await ctx.checkoutPosOrder({
      customerId: guestCust,
      productId: prod.id,
      vehicleUnitId: unit.id,
    });
    const warrantyRow = (
      await ctx.db.query('SELECT id::text AS id FROM warranties WHERE vehicle_unit_id = $1', [unit.id])
    ).rows[0];

    // Bare frame number lookup or direct warranty ID without proof is blocked
    assert.equal(
      (
        await ctx.request(
          `/warranties/lookup?frameNumber=${encodeURIComponent(unit.frame_number)}`,
          undefined,
          { method: 'GET', key: false },
        )
      ).status,
      403,
    );
    assert.equal(
      (await ctx.request(`/warranties/${warrantyRow.id}`, undefined, { method: 'GET', key: false })).status,
      403,
    );
    // Non-owner logged-in customer cannot read guest vehicle warranty
    assert.equal(
      (
        await ctx.request(
          `/warranties/lookup?frameNumber=${encodeURIComponent(unit.frame_number)}`,
          undefined,
          { actor: 'user', method: 'GET' },
        )
      ).status,
      403,
    );

    // Guest OTP challenge returns generic message regardless of existence
    const badCh = await ctx.request(
      '/warranties/guest/challenge',
      { frameNumber: 'NONEXISTENT-999', email: 'nobody@example.test' },
      { key: false },
    );
    assert.equal(badCh.status, 200);
    assert.equal((await badCh.json()).status, 'IF_MATCHED_CODE_SENT');

    const ch = await ctx.request(
      '/warranties/guest/challenge',
      { frameNumber: unit.frame_number, orderCode: pos.code, email: 'guest.warranty@example.test' },
      { key: false },
    );
    assert.equal(ch.status, 200);
    const notif = (
      await ctx.db.query(
        "SELECT body FROM notifications WHERE recipient = 'guest.warranty@example.test' AND event_key LIKE 'warranty-lookup:%' ORDER BY id DESC LIMIT 1",
      )
    ).rows[0];
    const message = notificationText(notif.body);
    assert.ok(message.includes(unit.frame_number), 'Notification must belong to this vehicle challenge');
    // A frame can contain six consecutive digits before the actual labelled OTP.
    const otpMatch = message.match(/:\s*(\d{6})\.(?:\s|$)/);
    assert.ok(otpMatch, 'OTP must be present in notification');

    const verifyRes = await ctx.request(
      '/warranties/guest/verify',
      { frameNumber: unit.frame_number, orderCode: pos.code, email: 'guest.warranty@example.test', otp: otpMatch[1] },
      { key: false },
    );
    assert.equal(verifyRes.status, 200);
    const guestCookie = verifyRes.headers.get('set-cookie').split(';')[0];

    const lookupRes = await ctx.request(
      `/warranties/lookup?frameNumber=${encodeURIComponent(unit.frame_number)}`,
      undefined,
      { cookie: guestCookie, method: 'GET', key: false },
    );
    assert.equal(lookupRes.status, 200);
    const lookupBody = await lookupRes.text();
    const lookupJson = JSON.parse(lookupBody);
    assert.equal(lookupJson.vehicle.frameNumber, unit.frame_number);
    assert.ok(lookupJson.policySnapshot);
    assert.ok(lookupJson.warrantyActionToken);
    assert.equal(lookupBody.includes('guest.warranty@example.test'), false, 'PII email must never leak');
    assert.equal(lookupBody.includes('0911222333'), false, 'PII phone must never leak');
    assert.equal(lookupBody.includes('7000000'), false, 'Internal COGS must never leak');

    // Verified guest can submit UC17 warranty request with action token
    const reqRes = await ctx.request(
      '/warranty-requests',
      {
        vehicleUnitId: unit.id,
        frameNumber: unit.frame_number,
        description: 'Động cơ có tiếng kêu bất thường khi chạy tốc độ cao',
        verified: true,
      },
      { cookie: guestCookie, csrf: lookupJson.warrantyActionToken },
    );
    assert.equal(reqRes.status, 201);
    const reqJson = await reqRes.json();
    assert.equal(reqJson.status, 'SUBMITTED');
  } finally {
    await ctx.app.close();
  }
});

test('UC17 -> UC33 -> UC34 -> UC57 preserves technical findings & enforces non-self-approval across warranty & return exceptions', async () => {
  const ctx = await setup();
  try {
    const cust = (
      await ctx.db.query(
        "SELECT c.id::text AS id FROM customers c JOIN users u ON u.id = c.user_id WHERE u.username = 'demo_user'",
      )
    ).rows[0];
    const { prod, unit } = await ctx.createVehicleProduct({ withPolicy: true });
    await ctx.checkoutPosOrder({ customerId: cust.id, productId: prod.id, vehicleUnitId: unit.id });

    // Expired policy coverage test + UC17 submit
    await ctx.db.query(
      "UPDATE warranties SET start_date = CURRENT_DATE - 500, end_date = CURRENT_DATE - 30, battery_warranty_end = CURRENT_DATE - 30, motor_warranty_end = CURRENT_DATE - 30 WHERE vehicle_unit_id = $1",
      [unit.id],
    );

    const submitKey = randomUUID();
    const s1 = await ctx.request(
      '/warranty-requests',
      { frameNumber: unit.frame_number, description: 'Sạc không vào điện sau khi sử dụng' },
      { actor: 'user', key: submitKey },
    );
    assert.equal(s1.status, 201);
    const created = await s1.json();
    // Idempotent replay returns same request
    const sReplay = await ctx.request(
      '/warranty-requests',
      { frameNumber: unit.frame_number, description: 'Sạc không vào điện sau khi sử dụng' },
      { actor: 'user', key: submitKey },
    );
    assert.equal(sReplay.status, 201);
    assert.equal((await sReplay.json()).id, created.id);
    // Changed payload with same key -> 409
    assert.equal(
      (
        await ctx.request(
          '/warranty-requests',
          { frameNumber: unit.frame_number, description: 'Thay đổi mô tả khác' },
          { actor: 'user', key: submitKey },
        )
      ).status,
      409,
    );

    // UC33 permission guard
    assert.equal(
      (
        await ctx.request(
          `/warranty-requests/${created.id}/receive`,
          { verified: true, condition: 'Xe trầy nhẹ' },
          { actor: 'sales' },
        )
      ).status,
      403,
    );

    // UC33 unverified person/frame refused
    assert.equal(
      (
        await ctx.request(
          `/warranty-requests/${created.id}/receive`,
          { verified: false, condition: 'Chưa xác thực' },
          { actor: 'tech' },
        )
      ).status,
      403,
    );

    const beforeInv = (
      await ctx.db.query('SELECT quantity_on_hand FROM inventories WHERE product_id = $1', [prod.id])
    ).rows[0].quantity_on_hand;

    // UC33 Receive by Technician
    const recvRes = await ctx.request(
      `/warranty-requests/${created.id}/receive`,
      { verified: true, frameNumber: unit.frame_number, condition: 'Vỏ nguyên vẹn, sạc không sáng đèn' },
      { actor: 'tech' },
    );
    assert.equal(recvRes.status, 201);

    // Confirm customer vehicle remains DELIVERED and inventory unaffected
    assert.equal(
      (await ctx.db.query('SELECT status FROM vehicle_units WHERE id = $1', [unit.id])).rows[0].status,
      'DELIVERED',
    );
    assert.equal(
      (await ctx.db.query('SELECT quantity_on_hand FROM inventories WHERE product_id = $1', [prod.id])).rows[0]
        .quantity_on_hand,
      beforeInv,
    );

    // UC34: Expired policy cannot be marked ELIGIBLE
    const invalidAssess = await ctx.request(
      `/warranty-requests/${created.id}/assessment`,
      {
        eligible: true,
        componentScope: 'BATTERY',
        evidence: 'Kiểm tra cell pin yếu',
        reason: 'Cố gắng chọn đủ điều kiện dù đã hết hạn',
      },
      { actor: 'tech', method: 'PATCH' },
    );
    assert.equal(invalidAssess.status, 409);

    // UC34: Technician marks INELIGIBLE cleanly
    const assessReason = 'Pin hết hạn bảo hành theo policy snapshot nhưng cell bị tụt áp bất thường';
    const assessRes = await ctx.request(
      `/warranty-requests/${created.id}/assessment`,
      {
        eligible: false,
        componentScope: 'BATTERY',
        evidence: 'Đo áp còn 36V sau 2h sạc',
        reason: assessReason,
      },
      { actor: 'tech', method: 'PATCH' },
    );
    assert.equal(assessRes.status, 200);

    // Escalate UC57 Warranty Exception
    const escRes = await ctx.request(
      `/warranty-requests/${created.id}/exception`,
      {
        reason: 'Khách hàng thân thiết vừa quá hạn 30 ngày, đề xuất hỗ trợ ngoại lệ pin',
        estimatedCost: '1500000.00',
        costResponsibility: 'STORE_ABSORBED',
      },
      { actor: 'tech' },
    );
    assert.equal(escRes.status, 201);
    const escalated = await escRes.json();

    // Manager (non-Owner / lacks UC57) cannot inspect or decide UC57
    assert.equal(
      (await ctx.request('/after-sales-exceptions', undefined, { actor: 'manager', method: 'GET' })).status,
      403,
    );
    assert.equal(
      (
        await ctx.request(
          `/after-sales-exceptions/${escalated.approvalId}/decision`,
          { decision: 'APPROVED', reason: 'Manager không có quyền UC57' },
          { actor: 'manager' },
        )
      ).status,
      403,
    );

    // Owner approves exception with CUSTOMER_SHARED, preserving UC34 technical findings verbatim
    const ownerDecRes = await ctx.request(
      `/after-sales-exceptions/${escalated.approvalId}/decision`,
      {
        decision: 'APPROVED',
        costResponsibility: 'CUSTOMER_SHARED',
        reason: 'Chấp thuận hỗ trợ chi phí đổi pin cho khách lâu năm',
        evidence: 'Biên bản thỏa thuận chia sẻ 50% chi phí',
      },
      { actor: 'owner' },
    );
    assert.equal(ownerDecRes.status, 201);
    const ownerDec = await ownerDecRes.json();
    assert.equal(ownerDec.technicalFindingPreserved, true);
    assert.equal(ownerDec.costResponsibility, 'CUSTOMER_SHARED');

    const wrAfter = (
      await ctx.db.query(
        'SELECT status, eligibility_status, eligibility_reason FROM warranty_requests WHERE id = $1',
        [created.id],
      )
    ).rows[0];
    assert.equal(wrAfter.status, 'ASSESSED');
    assert.equal(wrAfter.eligibility_status, 'INELIGIBLE', 'UC57 must never overwrite UC34 conclusion');
    assert.ok(wrAfter.eligibility_reason.includes(assessReason));

    // Final decision cannot be overturned
    assert.equal(
      (
        await ctx.request(
          `/after-sales-exceptions/${escalated.approvalId}/decision`,
          { decision: 'REJECTED', reason: 'Cố ý đổi quyết định cuối' },
          { actor: 'owner' },
        )
      ).status,
      409,
    );

    // Check out-of-window RETURN_EXCEPTION flow through UC57 as well
    const { prod: rProd, unit: rUnit } = await ctx.createVehicleProduct({ withPolicy: true });
    const retOrd = await ctx.checkoutPosOrder({ customerId: cust.id, productId: rProd.id, vehicleUnitId: rUnit.id });
    await ctx.db.query("UPDATE orders SET delivered_at = now() - interval '20 days' WHERE id = $1", [retOrd.orderId]);

    const retCreate = await ctx.request(
      '/staff/returns',
      {
        orderId: retOrd.orderId,
        orderItemId: retOrd.orderItemId,
        quantity: 1,
        requestType: 'RETURN',
        reason: 'Khách xin đổi trả ngoài hạn 7 ngày do sự cố vận hành',
      },
      { actor: 'sales' },
    );
    assert.equal(retCreate.status, 201);
    const retJson = await retCreate.json();

    const retEsc = await ctx.request(
      `/staff/returns/${retJson.id}/exception`,
      {
        reason: 'Quá hạn đổi trả thông thường nhưng lỗi nghiêm trọng cần Owner xem xét',
        costResponsibility: 'STORE_ABSORBED',
      },
      { actor: 'sales' },
    );
    assert.equal(retEsc.status, 201);
    const retApprovalId = (await retEsc.json()).approvalId;

    // UC51 manager decision blocked when Owner exception pending
    assert.equal(
      (
        await ctx.request(
          `/returns/${retJson.id}/decision`,
          { decision: 'APPROVED', approvedQty: 1, reason: 'Thử vượt quyền Owner' },
          { actor: 'manager' },
        )
      ).status,
      409,
    );

    const retOwnerDec = await ctx.request(
      `/after-sales-exceptions/${retApprovalId}/decision`,
      {
        decision: 'APPROVED',
        approvedQty: 1,
        costResponsibility: 'STORE_ABSORBED',
        reason: 'Owner duyệt nhận lại hàng ngoại lệ quá hạn',
      },
      { actor: 'owner' },
    );
    assert.equal(retOwnerDec.status, 201);
    assert.equal(
      (await ctx.db.query('SELECT status FROM return_requests WHERE id = $1', [retJson.id])).rows[0].status,
      'APPROVED',
    );
  } finally {
    await ctx.app.close();
  }
});
