const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { setupWorkflowContext } = require('./helpers/workflow-fixture.cjs');

test('WF01 complete online purchase flow: UC04/05 -> UC10 -> UC23 -> UC11 -> UC20 -> UC12 -> UC28 -> UC32 -> UC22 -> UC18/13/16', async () => {
  const priorTax = process.env.CHECKOUT_TAX_RATE_PERCENT;
  const priorFee = process.env.CHECKOUT_DELIVERY_FEE_VND;
  process.env.CHECKOUT_TAX_RATE_PERCENT = '10';
  process.env.CHECKOUT_DELIVERY_FEE_VND = '20000';

  const ctx = await setupWorkflowContext(['user', 'sales', 'manager', 'warehouse', 'accountant']);
  try {
    await ctx.clearCart('user');
    const { prod, units } = await ctx.createVehicleProduct({ price: '10000000.00', cost: '7000000.00', quantity: 1 });
    const promo = await ctx.createAndActivatePromo([prod.id], {
      discountType: 'FIXED',
      discountValue: '500000.00',
      maxDiscount: null,
    });

    // UC04 & UC05: public product catalog listing & detail expose exact price + active promo preview + image
    const listRes = await fetch(`${ctx.base}/products?q=${encodeURIComponent(prod.sku)}`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    const listMatch = listJson.items.find((item) => item.sku === prod.sku);
    assert.ok(listMatch);
    assert.equal(listMatch.list_price_exact, '10000000.00');

    const detailRes = await fetch(`${ctx.base}/products/${encodeURIComponent(prod.sku)}`);
    assert.equal(detailRes.status, 200);
    const detailJson = await detailRes.json();
    assert.equal(detailJson.data.listPriceExact, '10000000.00');
    assert.ok(detailJson.data.promotionPreview.some((p) => p.code === promo.code));

    // UC10: authenticated customer adds SKU to cart (stock must NOT yet be reserved)
    const addRes = await ctx.request(
      '/carts/items',
      { sku: prod.sku, quantity: 1 },
      { actor: 'user' },
    );
    assert.equal(addRes.status, 201);
    const invBeforeCheckout = (
      await ctx.db.query('SELECT quantity_on_hand, reserved_quantity FROM inventories WHERE product_id = $1', [prod.id])
    ).rows[0];
    assert.deepEqual(invBeforeCheckout, { quantity_on_hand: 1, reserved_quantity: 0 });

    // UC23: checkout quote applies promotion consistently before placing order
    const quoteRes = await ctx.request(
      `/orders/quote?fulfillmentMethod=DELIVERY&promotionCode=${encodeURIComponent(promo.code)}`,
      undefined,
      { actor: 'user' },
    );
    assert.equal(quoteRes.status, 200);
    const quote = await quoteRes.json();
    assert.equal(quote.subtotal, '10000000.00');
    assert.equal(quote.discountAmount, '500000.00');
    assert.ok(quote.quoteHash);

    // UC11: place online order -> PLACED, HELD reservation created atomically
    const orderRes = await ctx.request(
      '/orders',
      {
        receiverName: 'Khách WF01',
        receiverPhone: '0909111222',
        receiverEmail: 'wf01.buyer@example.test',
        shippingAddress: '123 Lê Lợi, Quận 1, TP.HCM',
        fulfillmentMethod: 'DELIVERY',
        paymentPreference: 'BANK_TRANSFER',
        promotionCode: promo.code,
        quoteHash: quote.quoteHash,
      },
      { actor: 'user' },
    );
    assert.equal(orderRes.status, 201);
    const placedOrder = await orderRes.json();
    assert.equal(placedOrder.status, 'PLACED');
    assert.equal(placedOrder.paymentStatus, 'UNPAID');

    const heldRow = (
      await ctx.db.query(
        `SELECT r.id::text AS reservation_id, r.status, i.reserved_quantity
         FROM order_items oi
         JOIN inventory_reservations r ON r.order_item_id = oi.id
         JOIN inventories i ON i.product_id = oi.product_id
         WHERE oi.order_id = $1`,
        [placedOrder.id],
      )
    ).rows[0];
    assert.equal(heldRow.status, 'HELD');
    assert.equal(heldRow.reserved_quantity, 1);

    // Prepaid BANK_TRANSFER order cannot be confirmed by UC20 before UC12 verification -> 409
    assert.equal(
      (
        await ctx.request(
          `/staff/orders/${placedOrder.id}/confirm`,
          undefined,
          { actor: 'sales', method: 'PATCH' },
        )
      ).status,
      409,
    );

    // UC12: accountant records manual bank transfer once -> PAID + cash_transactions POSTED
    const bankRef = `WF01BANK${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
    const payRes = await ctx.request(
      `/staff/payments/${placedOrder.id}/bank-transfer`,
      {
        amount: String(placedOrder.total).replace(/\.00$/, ''),
        bankReference: bankRef,
        evidenceNote: 'Sao kê ngân hàng khớp toàn bộ thanh toán đơn WF01',
      },
      { actor: 'accountant' },
    );
    assert.equal(payRes.status, 201);
    assert.equal((await payRes.json()).paymentStatus, 'PAID');

    // UC20: sales confirms paid online order without reserving twice -> CONFIRMED
    const confirmRes = await ctx.request(
      `/staff/orders/${placedOrder.id}/confirm`,
      undefined,
      { actor: 'sales', method: 'PATCH' },
    );
    assert.equal(confirmRes.status, 200);
    assert.equal((await confirmRes.json()).status, 'CONFIRMED');

    // UC28: warehouse verifies eligible frame and issues reservation -> PICKED & ALLOCATED
    const vehiclesRes = await ctx.request(
      `/inventory/reservations/${heldRow.reservation_id}/vehicles`,
      undefined,
      { actor: 'warehouse' },
    );
    assert.equal(vehiclesRes.status, 200);
    const vehiclesJson = await vehiclesRes.json();
    assert.ok(vehiclesJson.vehicles.some((v) => v.id === units[0].id));

    const issueRes = await ctx.request(
      `/inventory/reservations/${heldRow.reservation_id}/issue`,
      { vehicleUnitId: units[0].id },
      { actor: 'warehouse' },
    );
    assert.equal(issueRes.status, 201);
    assert.equal((await issueRes.json()).changed, true);

    // UC32: warehouse creates outbound shipment -> HANDED_OVER -> DELIVERED (triggers warranty activation!)
    const carrier = (await ctx.db.query("SELECT id::text AS id FROM carriers WHERE status='ACTIVE' ORDER BY id LIMIT 1")).rows[0];
    assert.ok(carrier, 'Active carrier required in test DB');
    const shipRes = await ctx.request(
      '/shipments',
      {
        shipmentType: 'OUTBOUND',
        sourceId: placedOrder.id,
        carrierId: carrier.id,
        trackingCode: `WF01TRK_${randomUUID().slice(0, 8)}`,
      },
      { actor: 'warehouse' },
    );
    assert.equal(shipRes.status, 201);
    const shipment = await shipRes.json();

    assert.equal(
      (
        await ctx.request(
          `/shipments/${shipment.shipmentId}`,
          {
            expectedStatus: 'PENDING',
            status: 'HANDED_OVER',
            proofUrl: 'https://evidence.example.test/wf01-handover',
          },
          { actor: 'warehouse', method: 'PATCH' },
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await ctx.request(
          `/shipments/${shipment.shipmentId}`,
          {
            expectedStatus: 'HANDED_OVER',
            status: 'DELIVERED',
            proofUrl: 'https://evidence.example.test/wf01-delivered',
          },
          { actor: 'warehouse', method: 'PATCH' },
        )
      ).status,
      200,
    );

    const afterDelivery = (
      await ctx.db.query(
        `SELECT o.status, o.delivered_at, vu.status AS unit_status, w.id::text AS warranty_id, w.policy_version
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         JOIN vehicle_units vu ON vu.id = oi.vehicle_unit_id
         LEFT JOIN warranties w ON w.order_item_id = oi.id
         WHERE o.id = $1`,
        [placedOrder.id],
      )
    ).rows[0];
    assert.equal(afterDelivery.status, 'DELIVERED');
    assert.ok(afterDelivery.delivered_at);
    assert.equal(afterDelivery.unit_status, 'ALLOCATED');
    assert.ok(afterDelivery.warranty_id, 'Delivery must activate customer warranty automatically');
    assert.equal(afterDelivery.policy_version, prod.warranty_policy_version);

    // UC22: sales issues original invoice for delivered paid order
    const invRes = await ctx.request(
      '/staff/invoices',
      { orderId: placedOrder.id, invoiceType: 'ORIGINAL' },
      { actor: 'sales' },
    );
    assert.equal(invRes.status, 201);
    const invJson = await invRes.json();
    assert.equal(invJson.invoice.invoiceType, 'ORIGINAL');

    // UC16 & UC13: customer sees order in personal history and tracking view
    const historyRes = await ctx.request('/customers/me/orders', undefined, { actor: 'user' });
    assert.equal(historyRes.status, 200);
    const historyJson = await historyRes.json();
    assert.ok(historyJson.orders.some((o) => o.code === placedOrder.code && o.status === 'DELIVERED'));

    const trackRes = await ctx.request(`/orders/${placedOrder.code}/tracking`, undefined, { actor: 'user' });
    assert.equal(trackRes.status, 200);
    const deliveredTrack = await trackRes.json();
    assert.equal(deliveredTrack.status, 'DELIVERED');

    // Delivered order cannot cancel pre-dispatch under WF11 -> 409
    const lateCancel = await ctx.request(
      `/orders/${placedOrder.code}/cancel`,
      { reason: 'Late attempt after delivery' },
      { actor: 'user', csrf: deliveredTrack.cancellationToken },
    );
    assert.equal(lateCancel.status, 409);

    // UC18: verified customer lookup shows activated warranty without internal cost/PII leakage
    const lookupRes = await ctx.request(
      `/warranties/lookup?frameNumber=${encodeURIComponent(units[0].frame_number)}`,
      undefined,
      { actor: 'user', key: false },
    );
    assert.equal(lookupRes.status, 200);
    const lookupText = await lookupRes.text();
    const lookup = JSON.parse(lookupText);
    assert.equal(lookup.warranty.id, afterDelivery.warranty_id);
    assert.equal(lookup.policySnapshot.versionCode, prod.warranty_policy_version);
    assert.equal(lookupText.includes('7000000'), false);
  } finally {
    if (priorTax === undefined) delete process.env.CHECKOUT_TAX_RATE_PERCENT;
    else process.env.CHECKOUT_TAX_RATE_PERCENT = priorTax;
    if (priorFee === undefined) delete process.env.CHECKOUT_DELIVERY_FEE_VND;
    else process.env.CHECKOUT_DELIVERY_FEE_VND = priorFee;
    await ctx.app.close();
  }
});

test('WF11 pre-dispatch order cancellation: UC11 -> UC12 -> UC14 -> UC28 hold release -> UC42 manual refund', async () => {
  const priorTax = process.env.CHECKOUT_TAX_RATE_PERCENT;
  const priorFee = process.env.CHECKOUT_DELIVERY_FEE_VND;
  process.env.CHECKOUT_TAX_RATE_PERCENT = '10';
  process.env.CHECKOUT_DELIVERY_FEE_VND = '0';

  const ctx = await setupWorkflowContext(['user', 'accountant', 'warehouse']);
  try {
    await ctx.clearCart('user');
    const acc = await ctx.createAccessoryProduct({ price: '400000.00', cost: '200000.00', quantity: 2 });

    assert.equal(
      (await ctx.request('/carts/items', { sku: acc.sku, quantity: 1 }, { actor: 'user' })).status,
      201,
    );
    const quoteRes = await ctx.request('/orders/quote?fulfillmentMethod=PICKUP', undefined, { actor: 'user' });
    assert.equal(quoteRes.status, 200);
    const quote = await quoteRes.json();

    const orderRes = await ctx.request(
      '/orders',
      {
        receiverName: 'Khách WF11',
        receiverPhone: '0909333444',
        receiverEmail: 'wf11.cancel@example.test',
        fulfillmentMethod: 'PICKUP',
        paymentPreference: 'BANK_TRANSFER',
        quoteHash: quote.quoteHash,
      },
      { actor: 'user' },
    );
    assert.equal(orderRes.status, 201);
    const order = await orderRes.json();

    const payRes = await ctx.request(
      `/staff/payments/${order.id}/bank-transfer`,
      {
        amount: String(order.total).replace(/\.00$/, ''),
        bankReference: `WF11BANK${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`,
        evidenceNote: 'Khách chuyển khoản trước khi quyết định hủy đơn',
      },
      { actor: 'accountant' },
    );
    assert.equal(payRes.status, 201);

    const track = await (
      await ctx.request(`/orders/${order.code}/tracking`, undefined, { actor: 'user' })
    ).json();
    const cancelRes = await ctx.request(
      `/orders/${order.code}/cancel`,
      { reason: 'Khách đổi kế hoạch trước khi xuất kho' },
      { actor: 'user', csrf: track.cancellationToken },
    );
    assert.equal(cancelRes.status, 201);
    assert.equal((await cancelRes.json()).status, 'CANCEL_REQUESTED');

    // UC28 hold release verified atomically
    const releaseCheck = (
      await ctx.db.query(
        `SELECT r.status AS hold_status, i.reserved_quantity, ref.id::text AS refund_id, ref.status AS refund_status, ref.amount::text AS refund_amount
         FROM order_items oi
         JOIN inventory_reservations r ON r.order_item_id = oi.id
         JOIN inventories i ON i.product_id = oi.product_id
         JOIN refunds ref ON ref.order_id = oi.order_id
         WHERE oi.order_id = $1`,
        [order.id],
      )
    ).rows[0];
    assert.equal(releaseCheck.hold_status, 'RELEASED');
    assert.equal(releaseCheck.reserved_quantity, 0);
    assert.equal(releaseCheck.refund_status, 'PENDING');
    assert.equal(releaseCheck.refund_amount, order.total);

    // UC42 settle pending auto-created refund once
    const settleRes = await ctx.request(
      `/staff/refunds/${releaseCheck.refund_id}/settle`,
      {
        status: 'SUCCESS',
        bankReference: `WF11OUT${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`,
        evidenceNote: 'Kế toán chuyển khoản hoàn lại đủ cho khách hủy trước xuất',
      },
      { actor: 'accountant' },
    );
    assert.equal(settleRes.status, 201);

    const finalState = (
      await ctx.db.query(
        `SELECT o.status, o.payment_status,
                (SELECT count(*)::int FROM cash_transactions WHERE source_type = 'REFUND' AND source_id = $2 AND status = 'POSTED') AS cash_out_count
         FROM orders o WHERE o.id = $1`,
        [order.id, releaseCheck.refund_id],
      )
    ).rows[0];
    assert.equal(finalState.status, 'CANCELED');
    assert.equal(finalState.payment_status, 'REFUNDED');
    assert.equal(finalState.cash_out_count, 1);

    // Customer sees CANCELED + REFUNDED in tracking & history without extra tracking notification leak
    const finalTrackRes = await ctx.request(`/orders/${order.code}/tracking`, undefined, { actor: 'user' });
    assert.equal(finalTrackRes.status, 200);
    const finalTrack = await finalTrackRes.json();
    assert.equal(finalTrack.status, 'CANCELED');
    assert.equal(finalTrack.paymentStatus, 'REFUNDED');

    const histRes = await ctx.request('/customers/me/orders', undefined, { actor: 'user' });
    assert.equal(histRes.status, 200);
    const histJson = await histRes.json();
    assert.ok(histJson.orders.some((o) => o.code === order.code && o.status === 'CANCELED'));
  } finally {
    if (priorTax === undefined) delete process.env.CHECKOUT_TAX_RATE_PERCENT;
    else process.env.CHECKOUT_TAX_RATE_PERCENT = priorTax;
    if (priorFee === undefined) delete process.env.CHECKOUT_DELIVERY_FEE_VND;
    else process.env.CHECKOUT_DELIVERY_FEE_VND = priorFee;
    await ctx.app.close();
  }
});
