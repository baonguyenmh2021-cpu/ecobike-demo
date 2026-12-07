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
    assert.equal(
      (await db.query('SELECT current_database() AS name')).rows[0].name,
      process.env.DB_NAME,
    );
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
    const actors = {};
    for (const name of ['sales', 'manager', 'warehouse', 'accountant', 'owner', 'user']) {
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

    const createVehicleProduct = async (price = '10000000.00', cost = '7000000.00') => {
      const sku = `RETV_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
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
          [sku, `Return Bike ${sku}`, price, cost],
        )
      ).rows[0];
      await db.query(
        'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,2,0,0,1)',
        [prod.id],
      );
      const unit = (
        await db.query(
          `INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost)
           VALUES ($1,$2,'AVAILABLE',$3) RETURNING id::text AS id, frame_number`,
          [prod.id, `RETFRM-${randomUUID().slice(0, 8).toUpperCase()}`, cost],
        )
      ).rows[0];
      await db.query(
        `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
           source_type,source_id,operation_key,actor_id)
         VALUES ($1,$2,'PURCHASE_RECEIPT',2,$3,'TEST_FIXTURE',$4,$5,$6)`,
        [prod.id, unit.id, cost, prod.id, `test-init:${prod.id}`, actors.warehouse.user.id],
      );
      return { prod, unit };
    };

    const createAccessoryProduct = async (price = '500000.00', cost = '300000.00', qty = 5) => {
      const sku = `RETA_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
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
          [sku, `Return Acc ${sku}`, price, cost],
        )
      ).rows[0];
      await db.query(
        `INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,
           average_unit_cost,min_quantity) VALUES ($1,$2,0,0,$3,1)`,
        [prod.id, qty, cost],
      );
      await db.query(
        `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
           source_type,source_id,operation_key,actor_id)
         VALUES ($1,NULL,'PURCHASE_RECEIPT',$2,$3,'TEST_FIXTURE',$4,$5,$6)`,
        [prod.id, qty, cost, prod.id, `test-init:${prod.id}`, actors.warehouse.user.id],
      );
      return prod;
    };

    const checkoutPosOrder = async ({
      customerId = null,
      productId,
      quantity,
      vehicleUnitId = null,
      issueInvoiceNow = true,
    }) => {
      const draftRes = await request(
        '/pos/drafts',
        {
          customerId,
          items: [{ productId, quantity }],
          manualDiscountAmount: '0.00',
        },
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
          issueInvoice: issueInvoiceNow,
          vehicleAssignments: vehicleUnitId ? [{ productId, vehicleUnitId }] : [],
        },
        { actor: 'sales' },
      );
      assert.equal(checkoutRes.status, 201);
      const checkout = await checkoutRes.json();
      const itemRow = (
        await db.query(
          'SELECT id::text AS id FROM order_items WHERE order_id = $1 AND product_id = $2',
          [checkout.orderId, productId],
        )
      ).rows[0];
      const payRow = (
        await db.query(
          "SELECT id::text AS id FROM payments WHERE order_id = $1 AND status = 'SUCCESS'",
          [checkout.orderId],
        )
      ).rows[0];
      return { ...checkout, orderItemId: itemRow.id, paymentId: payRow.id };
    };

    return {
      app,
      db,
      base,
      actors,
      request,
      createVehicleProduct,
      createAccessoryProduct,
      checkoutPosOrder,
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}

test('WF05 happy path: UC15 customer return -> UC51 approval -> UC25 receive & restockable QC -> UC22 adjustment -> UC42 refund -> UC52 net reduction', async () => {
  const f = await setup();
  try {
    const { prod, unit } = await f.createVehicleProduct('10000000.00', '7000000.00');
    const cust = (
      await f.db.query('SELECT id::text AS id FROM customers WHERE user_id = $1', [
        f.actors.user.user.id,
      ])
    ).rows[0];
    const order = await f.checkoutPosOrder({
      customerId: cust.id,
      productId: prod.id,
      quantity: 1,
      vehicleUnitId: unit.id,
      issueInvoiceNow: true,
    });

    const eligRes = await f.request(
      `/returns/eligibility?orderCode=${order.orderCode}`,
      undefined,
      { actor: 'user' },
    );
    assert.equal(eligRes.status, 200);
    const elig = await eligRes.json();
    assert.equal(elig.orderEligible, true);
    assert.equal(elig.withinReturnWindow, true);
    assert.equal(elig.items[0].remainingQty, 1);

    const reqKey = randomUUID();
    const createRes = await f.request(
      '/returns',
      {
        orderCode: order.orderCode,
        orderItemId: order.orderItemId,
        quantity: 1,
        requestType: 'RETURN',
        reason: 'Xe bị kêu thắng khi vận hành thực tế',
        frameNumber: unit.frame_number,
        verified: true,
      },
      { actor: 'user', key: reqKey },
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.status, 'REQUESTED');
    assert.equal(created.withinReturnWindow, true);

    // Same idempotency key returns identical created object
    const replayRes = await f.request(
      '/returns',
      {
        orderCode: order.orderCode,
        orderItemId: order.orderItemId,
        quantity: 1,
        requestType: 'RETURN',
        reason: 'Xe bị kêu thắng khi vận hành thực tế',
        frameNumber: unit.frame_number,
        verified: true,
      },
      { actor: 'user', key: reqKey },
    );
    assert.equal(replayRes.status, 201);
    assert.equal((await replayRes.json()).id, created.id);

    // Exceeding qty blocked 409
    const overRes = await f.request(
      '/returns',
      {
        orderCode: order.orderCode,
        orderItemId: order.orderItemId,
        quantity: 1,
        reason: 'Yêu cầu trùng số lượng',
        verified: true,
      },
      { actor: 'user' },
    );
    assert.equal(overRes.status, 409);

    // UC51 Manager approves standard return
    const decideRes = await f.request(
      `/returns/${created.id}/decision`,
      { decision: 'APPROVED', reason: 'Trong hạn 7 ngày và đúng số khung đã bàn giao', approvedQty: 1 },
      { actor: 'manager' },
    );
    assert.equal(decideRes.status, 201);
    assert.equal((await decideRes.json()).status, 'APPROVED');

    // UC25 Staff receives into quarantine -> available STILL unchanged!
    const invBefore = (
      await f.db.query(
        'SELECT quantity_on_hand, quarantine_quantity, (quantity_on_hand - reserved_quantity - quarantine_quantity) AS available FROM inventories WHERE product_id = $1',
        [prod.id],
      )
    ).rows[0];
    assert.equal(invBefore.available, 1);

    const receiveRes = await f.request(
      `/staff/returns/${created.id}/receive`,
      {
        proofValid: true,
        frameNumber: unit.frame_number,
        conditionNote: 'Xe sạch, đủ phụ kiện, đưa vào khu cách ly chờ QC',
      },
      { actor: 'sales' },
    );
    assert.equal(receiveRes.status, 201);
    const received = await receiveRes.json();
    assert.equal(received.status, 'APPROVED');
    assert.equal(received.qcStatus, 'PENDING');

    const invAfterReceive = (
      await f.db.query(
        'SELECT quantity_on_hand, quarantine_quantity, (quantity_on_hand - reserved_quantity - quarantine_quantity) AS available FROM inventories WHERE product_id = $1',
        [prod.id],
      )
    ).rows[0];
    assert.equal(invAfterReceive.quantity_on_hand, 2);
    assert.equal(invAfterReceive.quarantine_quantity, 1);
    assert.equal(invAfterReceive.available, 1);
    assert.equal(
      (await f.db.query('SELECT status FROM vehicle_units WHERE id = $1', [unit.id])).rows[0].status,
      'RETURN_QC',
    );

    // UC25 QC RESTOCKABLE completes return -> vehicle AVAILABLE, available = 2, net/tax/COGS populated
    const qcRes = await f.request(
      `/returns/${created.id}/qc`,
      { disposition: 'RESTOCKABLE', qcNote: 'Đã kiểm tra kỹ thuật, xe đạt chuẩn nhập bán lại' },
      { actor: 'warehouse' },
    );
    assert.equal(qcRes.status, 201);
    const qcData = await qcRes.json();
    assert.equal(qcData.status, 'COMPLETED');
    assert.equal(qcData.qcStatus, 'PASSED');
    assert.equal(qcData.netReturnAmount, '10000000.00');
    assert.equal(qcData.cogsReversalAmount, '7000000.00');

    const invAfterQc = (
      await f.db.query(
        'SELECT quantity_on_hand, quarantine_quantity, (quantity_on_hand - reserved_quantity - quarantine_quantity) AS available FROM inventories WHERE product_id = $1',
        [prod.id],
      )
    ).rows[0];
    assert.equal(invAfterQc.available, 2);
    assert.equal(invAfterQc.quarantine_quantity, 0);
    assert.equal(
      (await f.db.query('SELECT status FROM vehicle_units WHERE id = $1', [unit.id])).rows[0].status,
      'AVAILABLE',
    );
    const ledgerBal = (
      await f.db.query(
        'SELECT COALESCE(sum(signed_qty), 0)::int AS bal FROM stock_movements WHERE product_id = $1',
        [prod.id],
      )
    ).rows[0].bal;
    assert.equal(ledgerBal, invAfterQc.quantity_on_hand);

    // Connect UC22 Adjustment Invoice
    const adjRes = await f.request(
      '/staff/invoices',
      { orderId: order.orderId, invoiceType: 'ADJUSTMENT', returnRequestId: created.id },
      { actor: 'sales' },
    );
    assert.equal(adjRes.status, 201);
    const adjInv = (await adjRes.json()).invoice;
    assert.equal(adjInv.invoiceType, 'ADJUSTMENT');
    assert.equal(adjInv.totalAmount, '-10000000.00');

    // Connect UC42 Refund create + confirm SUCCESS
    const refCreateRes = await f.request(
      '/staff/refunds',
      {
        paymentId: order.paymentId,
        amount: '10000000',
        returnRequestId: created.id,
        reason: 'Hoàn tiền theo phiếu đổi trả đã QC đạt',
      },
      { actor: 'accountant' },
    );
    assert.equal(refCreateRes.status, 201);
    const refId = (await refCreateRes.json()).refundId;

    const refSettleRes = await f.request(
      `/staff/refunds/${refId}/settle`,
      {
        status: 'SUCCESS',
        bankReference: `RFBANK-${randomUUID().slice(0, 8).toUpperCase()}`,
        evidenceNote: 'Đã chuyển hoàn đủ 10.000.000đ cho khách hàng',
      },
      { actor: 'accountant' },
    );
    assert.equal(refSettleRes.status, 201);
    assert.equal((await refSettleRes.json()).status, 'SUCCESS');

    // Connect UC52 Revenue Report sees RETURN event
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
      new Date(),
    );
    const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
      new Date(Date.now() + 86400000),
    );
    const revRes = await f.request(
      `/reports/revenue?from=${today}&to=${tomorrow}&channel=POS`,
      undefined,
      { actor: 'manager' },
    );
    assert.equal(revRes.status, 200);
    const rev = await revRes.json();
    assert.ok(rev.entries.some((e) => e.type === 'RETURN' && e.id === created.id && e.valid));
  } finally {
    await f.app.close();
  }
});

test('UC25 receive-first before approval + UC51 rejection cleanly releases quarantine back out without inventory/ledger drift', async () => {
  const f = await setup();
  try {
    const { prod, unit } = await f.createVehicleProduct('9000000.00', '6000000.00');
    const order = await f.checkoutPosOrder({
      customerId: null,
      productId: prod.id,
      quantity: 1,
      vehicleUnitId: unit.id,
      issueInvoiceNow: false,
    });

    // Staff creates counter return for guest POS order
    const createRes = await f.request(
      '/staff/returns',
      {
        orderId: order.orderId,
        orderItemId: order.orderItemId,
        quantity: 1,
        requestType: 'RETURN',
        reason: 'Khách tại quầy đề nghị trả xe sau khi đi thử',
      },
      { actor: 'sales' },
    );
    assert.equal(createRes.status, 201);
    const ret = await createRes.json();

    // Proof invalid rejected 409 without touching inventory
    const badReceive = await f.request(
      `/staff/returns/${ret.id}/receive`,
      { proofValid: false, frameNumber: unit.frame_number, conditionNote: 'Sai chứng từ' },
      { actor: 'sales' },
    );
    assert.equal(badReceive.status, 409);

    // UC25 receive before Manager approval -> RECEIVED_PENDING_APPROVAL
    const receiveRes = await f.request(
      `/staff/returns/${ret.id}/receive`,
      { proofValid: true, frameNumber: unit.frame_number, conditionNote: 'Đưa vào cách ly chờ duyệt' },
      { actor: 'sales' },
    );
    assert.equal(receiveRes.status, 201);
    assert.equal((await receiveRes.json()).status, 'RECEIVED_PENDING_APPROVAL');

    // UC51 Manager REJECTS -> quarantine automatically released back out (`RETURN_REJECT_OUT`)
    const rejectRes = await f.request(
      `/returns/${ret.id}/decision`,
      { decision: 'REJECTED', reason: 'Không thuộc lỗi kỹ thuật theo chính sách tiêu chuẩn' },
      { actor: 'manager' },
    );
    assert.equal(rejectRes.status, 201);
    assert.equal((await rejectRes.json()).status, 'REJECTED');

    const inv = (
      await f.db.query(
        'SELECT quantity_on_hand, quarantine_quantity FROM inventories WHERE product_id = $1',
        [prod.id],
      )
    ).rows[0];
    assert.equal(inv.quantity_on_hand, 1);
    assert.equal(inv.quarantine_quantity, 0);
    assert.equal(
      (await f.db.query('SELECT status FROM vehicle_units WHERE id = $1', [unit.id])).rows[0].status,
      'DELIVERED',
    );
    const bal = (
      await f.db.query(
        'SELECT COALESCE(sum(signed_qty), 0)::int AS bal FROM stock_movements WHERE product_id = $1',
        [prod.id],
      )
    ).rows[0].bal;
    assert.equal(bal, 1);

    // Refund & adjustment invoice blocked for rejected return
    const badRefund = await f.request(
      '/staff/refunds',
      {
        paymentId: order.paymentId,
        amount: '9000000',
        returnRequestId: ret.id,
        reason: 'Thử hoàn tiền đơn đổi trả đã từ chối',
      },
      { actor: 'accountant' },
    );
    assert.equal(badRefund.status, 409);
  } finally {
    await f.app.close();
  }
});

test('Partial accessory return + UC51 reduced approvedQty releases excess quarantine and blocks expired window / self-approval', async () => {
  const f = await setup();
  try {
    const acc = await f.createAccessoryProduct('500000.00', '300000.00', 5);
    const order = await f.checkoutPosOrder({
      customerId: null,
      productId: acc.id,
      quantity: 3,
      issueInvoiceNow: false,
    });

    // 1. Staff creates return for qty 2, receives 2 into quarantine, Manager approves only 1
    const c1 = await (
      await f.request(
        '/staff/returns',
        {
          orderId: order.orderId,
          orderItemId: order.orderItemId,
          quantity: 2,
          reason: 'Khách trả 2 phụ kiện chưa bóc hộp',
        },
        { actor: 'sales' },
      )
    ).json();

    assert.equal(
      (
        await f.request(
          `/staff/returns/${c1.id}/receive`,
          { proofValid: true, conditionNote: 'Nhận 2 hộp phụ kiện vào cách ly' },
          { actor: 'sales' },
        )
      ).status,
      201,
    );

    // Non-manager denied
    assert.equal(
      (
        await f.request(
          `/returns/${c1.id}/decision`,
          { decision: 'APPROVED', approvedQty: 1, reason: 'Nhân viên bán hàng tự duyệt' },
          { actor: 'sales' },
        )
      ).status,
      403,
    );

    // Manager approves partial 1 -> 1 unit auto-released back out from quarantine!
    const dec1 = await f.request(
      `/returns/${c1.id}/decision`,
      { decision: 'APPROVED', approvedQty: 1, reason: 'Chỉ duyệt 1 hộp còn nguyên seal' },
      { actor: 'manager' },
    );
    assert.equal(dec1.status, 201);
    assert.equal((await dec1.json()).approvedQty, 1);

    const midInv = (
      await f.db.query(
        'SELECT quantity_on_hand, quarantine_quantity FROM inventories WHERE product_id = $1',
        [acc.id],
      )
    ).rows[0];
    assert.equal(midInv.quantity_on_hand, 3);
    assert.equal(midInv.quarantine_quantity, 1);

    // Standard approval cannot use UNSELLABLE QC without Owner UC57 exception
    const badQc = await f.request(
      `/returns/${c1.id}/qc`,
      { disposition: 'UNSELLABLE', qcNote: 'Thử chọn hư hỏng khi chỉ duyệt UC51 thường' },
      { actor: 'warehouse' },
    );
    assert.equal(badQc.status, 409);

    // Complete QC RESTOCKABLE for approved 1
    const qc1 = await f.request(
      `/returns/${c1.id}/qc`,
      { disposition: 'RESTOCKABLE', qcNote: '1 hộp đạt chuẩn bán lại' },
      { actor: 'warehouse' },
    );
    assert.equal(qc1.status, 201);

    // 2. Expired RETURN_WINDOW_DAYS: Manager UC51 rejects approval with 409, staff escalates UC57
    await f.db.query(
      "UPDATE orders SET completed_at = now() - interval '30 days' WHERE id = $1",
      [order.orderId],
    );

    const c2 = await (
      await f.request(
        '/staff/returns',
        {
          orderId: order.orderId,
          orderItemId: order.orderItemId,
          quantity: 1,
          reason: 'Khách yêu cầu trả thêm 1 chiếc sau 30 ngày',
        },
        { actor: 'sales' },
      )
    ).json();

    const expiredDecide = await f.request(
      `/returns/${c2.id}/decision`,
      { decision: 'APPROVED', reason: 'Thử duyệt khi đã quá 7 ngày chính sách' },
      { actor: 'manager' },
    );
    assert.equal(expiredDecide.status, 409);

    const escRes = await f.request(
      `/staff/returns/${c2.id}/exception`,
      { reason: 'Quá hạn 30 ngày, trình Owner duyệt ngoại lệ UC57', costResponsibility: 'STORE_ABSORBED' },
      { actor: 'sales' },
    );
    assert.equal(escRes.status, 201);
    const esc = await escRes.json();
    assert.equal(esc.approvalType, 'RETURN_EXCEPTION');

    // Manager UC51 cannot decide pending RETURN_EXCEPTION either
    const managerOnExc = await f.request(
      `/returns/${c2.id}/decision`,
      { decision: 'REJECTED', reason: 'Thử can thiệp ngoại lệ đang chờ Owner' },
      { actor: 'manager' },
    );
    assert.equal(managerOnExc.status, 409);
  } finally {
    await f.app.close();
  }
});
