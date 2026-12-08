const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { setupWorkflowContext } = require('./helpers/workflow-fixture.cjs');

test('WF09 catalog lifecycle: UC26 SKU + image + policy -> UC55 Owner approve & due apply -> UC48 promo -> UC04/05 public -> UC23 quote -> repricing preserves old order', async () => {
  const priorTax = process.env.CHECKOUT_TAX_RATE_PERCENT;
  const priorFee = process.env.CHECKOUT_DELIVERY_FEE_VND;
  process.env.CHECKOUT_TAX_RATE_PERCENT = '10';
  process.env.CHECKOUT_DELIVERY_FEE_VND = '0';

  const ctx = await setupWorkflowContext(['warehouse', 'owner', 'manager', 'user']);
  try {
    await ctx.clearCart('user');
    const category = (await ctx.db.query('SELECT id::text AS id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
    const eMotor = (await ctx.db.query("SELECT id::text AS id FROM vehicle_types WHERE code = 'E_MOTORBIKE'")).rows[0].id;
    const policyCode = (
      await ctx.db.query(
        'SELECT version_code FROM warranty_policies WHERE approved_by IS NOT NULL AND effective_at < now() ORDER BY id LIMIT 1',
      )
    ).rows[0].version_code;

    // UC26: warehouse creates draft product with bicycle + electric specs & image ref
    const sku = `WF09-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
    const createRes = await ctx.request(
      '/staff/products',
      {
        sku,
        name: `Xe máy điện WF09 ${sku}`,
        productKind: 'VEHICLE',
        categoryId: category,
        brandId: null,
        vehicleTypeId: eMotor,
        description: 'Mẫu xe mới quy trình WF09 từ nháp kỹ thuật đến bán hàng',
        color: 'Xanh rêu',
        bicycleSpecs: null,
        electricSpecs: {
          batteryType: 'LFP',
          voltage: '60.00',
          capacity: '22.00',
          motorPower: 1200,
          rangeKm: '85.00',
          requiresPlate: true,
        },
      },
      { actor: 'warehouse' },
    );
    assert.equal(createRes.status, 201);
    let draft = await createRes.json();

    const imgRes = await ctx.request(
      `/staff/products/${draft.id}/images`,
      {
        expectedVersion: draft.version,
        imageUrl: `https://images.example.test/${sku}.webp`,
        altText: 'Ảnh minh họa xe máy điện WF09',
        isPrimary: true,
      },
      { actor: 'warehouse' },
    );
    assert.equal(imgRes.status, 201);
    draft = await imgRes.json();

    // UC26: submit activation package effective in ~3s
    const submitRes = await ctx.request(
      `/staff/products/${draft.id}/submit`,
      {
        expectedVersion: draft.version,
        proposedPrice: '15000000.00',
        effectiveAt: new Date(Date.now() + 3000).toISOString(),
        warrantyPolicyVersion: policyCode,
        imagesMatchSku: true,
        reason: 'Trình duyệt mở bán mẫu xe máy điện WF09',
      },
      { actor: 'warehouse' },
    );
    assert.equal(submitRes.status, 201);
    const submitted = await submitRes.json();

    // Not yet public before Owner approval & due application
    assert.equal((await fetch(`${ctx.base}/products/${encodeURIComponent(sku)}`)).status, 404);

    // UC55: Owner independently approves activation package
    const approveRes = await ctx.request(
      `/pricing/proposals/${submitted.approval.id}/decision`,
      {
        expectedVersion: submitted.version,
        decision: 'APPROVED',
        reason: 'Chủ cửa hàng duyệt kích hoạt giá và chính sách bảo hành WF09',
        imagesReviewed: true,
      },
      { actor: 'owner' },
    );
    assert.equal(approveRes.status, 201);
    const approved = await approveRes.json();

    // Not yet due -> 409
    assert.equal(
      (
        await ctx.request(
          `/pricing/proposals/${submitted.approval.id}/apply-due`,
          { expectedVersion: approved.productVersion },
          { actor: 'owner' },
        )
      ).status,
      409,
    );

    const deadline = Date.now() + 10000;
    while (
      !(
        await ctx.db.query(
          'SELECT effective_at <= clock_timestamp() AS due FROM product_price_history WHERE approval_id = $1',
          [submitted.approval.id],
        )
      ).rows[0]?.due
    ) {
      assert.ok(Date.now() < deadline, 'Expected activation effective time to arrive');
      await new Promise((r) => setTimeout(r, 150));
    }

    const applyRes = await ctx.request(
      `/pricing/proposals/${submitted.approval.id}/apply-due`,
      { expectedVersion: approved.productVersion },
      { actor: 'owner' },
    );
    assert.equal(applyRes.status, 201);

    // Stock product so customer can quote & checkout
    await ctx.db.query(
      'INSERT INTO inventories(product_id, quantity_on_hand, reserved_quantity, quarantine_quantity, min_quantity, average_unit_cost) VALUES ($1, 5, 0, 0, 1, 10000000)',
      [draft.id],
    );

    // UC48: Manager launches public SKU campaign
    const promo = await ctx.createAndActivatePromo([draft.id], {
      discountType: 'FIXED',
      discountValue: '1000000.00',
      maxDiscount: null,
    });

    // UC04 & UC05: Product is now live publicly with exact price string and active promo preview
    const listJson = await (await fetch(`${ctx.base}/products?q=${encodeURIComponent(sku)}`)).json();
    assert.equal(listJson.items.length, 1);
    assert.equal(listJson.items[0].list_price_exact, '15000000.00');

    const detailJson = await (await fetch(`${ctx.base}/products/${encodeURIComponent(sku)}`)).json();
    assert.equal(detailJson.data.listPriceExact, '15000000.00');
    assert.ok(detailJson.data.promotionPreview.some((p) => p.code === promo.code));

    // UC23 + UC11: Customer quotes with promo & places order snapshotting 15,000,000 and current warranty policy
    assert.equal((await ctx.request('/carts/items', { sku, quantity: 1 }, { actor: 'user' })).status, 201);
    const quote1Res = await ctx.request(
      `/orders/quote?fulfillmentMethod=PICKUP&promotionCode=${encodeURIComponent(promo.code)}`,
      undefined,
      { actor: 'user' },
    );
    assert.equal(quote1Res.status, 200);
    const quote1 = await quote1Res.json();
    assert.equal(quote1.discountAmount, '1000000.00');

    const oldOrderRes = await ctx.request(
      '/orders',
      {
        receiverName: 'Khách WF09 Trước Tăng Giá',
        receiverPhone: '0909555666',
        receiverEmail: 'wf09@example.test',
        fulfillmentMethod: 'PICKUP',
        paymentPreference: 'PAY_AT_PICKUP',
        promotionCode: promo.code,
        quoteHash: quote1.quoteHash,
      },
      { actor: 'user' },
    );
    assert.equal(oldOrderRes.status, 201);
    const oldOrder = await oldOrderRes.json();

    // UC26 -> UC55 active SKU repricing to 16,500,000 -> old order snapshot stays 15,000,000 while fresh cart quotes 16,500,000
    const activeProduct = await (await ctx.request(`/staff/products/${draft.id}`, undefined, { actor: 'warehouse' })).json();
    const repriceRes = await ctx.request(
      `/staff/products/${draft.id}/price-proposals`,
      {
        expectedVersion: activeProduct.version,
        proposedPrice: '16500000.00',
        effectiveAt: new Date(Date.now() + 3000).toISOString(),
        reason: 'Điều chỉnh giá niêm yết lô mới WF09',
      },
      { actor: 'warehouse' },
    );
    assert.equal(repriceRes.status, 201);
    const repriceReq = await repriceRes.json();

    const repriceDec = await ctx.request(
      `/pricing/proposals/${repriceReq.approval.id}/decision`,
      {
        expectedVersion: repriceReq.version,
        decision: 'APPROVED',
        reason: 'Chủ cửa hàng duyệt bảng giá mới WF09',
        imagesReviewed: false,
      },
      { actor: 'owner' },
    );
    assert.equal(repriceDec.status, 201);
    const approvedReprice = await repriceDec.json();

    const repriceDeadline = Date.now() + 10000;
    while (
      !(
        await ctx.db.query(
          'SELECT effective_at <= clock_timestamp() AS due FROM product_price_history WHERE approval_id = $1',
          [repriceReq.approval.id],
        )
      ).rows[0]?.due
    ) {
      assert.ok(Date.now() < repriceDeadline, 'Expected repricing effective time to arrive');
      await new Promise((r) => setTimeout(r, 150));
    }

    assert.equal(
      (
        await ctx.request(
          `/pricing/proposals/${repriceReq.approval.id}/apply-due`,
          { expectedVersion: approvedReprice.productVersion },
          { actor: 'owner' },
        )
      ).status,
      201,
    );

    const oldItem = (
      await ctx.db.query('SELECT unit_price::text AS unit_price, policy_version FROM order_items WHERE order_id = $1', [
        oldOrder.id,
      ])
    ).rows[0];
    assert.equal(oldItem.unit_price, '15000000.00');
    assert.equal(oldItem.policy_version, policyCode);

    assert.equal((await ctx.request('/carts/items', { sku, quantity: 1 }, { actor: 'user' })).status, 201);
    const quote2 = await (
      await ctx.request('/orders/quote?fulfillmentMethod=PICKUP', undefined, { actor: 'user' })
    ).json();
    assert.equal(quote2.subtotal, '16500000.00');
  } finally {
    if (priorTax === undefined) delete process.env.CHECKOUT_TAX_RATE_PERCENT;
    else process.env.CHECKOUT_TAX_RATE_PERCENT = priorTax;
    if (priorFee === undefined) delete process.env.CHECKOUT_DELIVERY_FEE_VND;
    else process.env.CHECKOUT_DELIVERY_FEE_VND = priorFee;
    await ctx.app.close();
  }
});

test('WF06 approval governance: non-self-approval, stale version refusal, and atomic rollback on rejection across UC50 & UC56', async () => {
  const ctx = await setupWorkflowContext(['warehouse', 'manager', 'sales', 'owner']);
  try {
    // 1) UC50 procurement approval: warehouse proposes small PO -> self/owner blocked, stale version refused, manager rejects safely without budget/SENT mutation
    const supplier = (await ctx.db.query("SELECT id::text AS id FROM suppliers WHERE status = 'ACTIVE' ORDER BY id LIMIT 1")).rows[0];
    const acc = await ctx.createAccessoryProduct({ price: '100000.00', cost: '50000.00', quantity: 2 });

    const poRes = await ctx.request(
      '/purchase-orders',
      { supplierId: supplier.id, lines: [{ productId: acc.id, quantity: 1, unitCost: '50000.00' }] },
      { actor: 'warehouse' },
    );
    assert.equal(poRes.status, 201);
    const po = await poRes.json();

    const subRes = await ctx.request(`/purchase-orders/${po.id}/submit`, { expectedVersion: 1 }, { actor: 'warehouse' });
    assert.equal(subRes.status, 201);
    const sub = await subRes.json();
    assert.equal(sub.approvalUseCase, 'UC50');

    assert.equal(
      (
        await ctx.request(
          `/purchase-approvals/${sub.approvalId}/decision`,
          { expectedVersion: 2, decision: 'APPROVED', reason: 'Người lập tự duyệt' },
          { actor: 'warehouse' },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await ctx.request(
          `/purchase-approvals/${sub.approvalId}/decision`,
          { expectedVersion: 99, decision: 'APPROVED', reason: 'Sai phiên bản kỳ vọng' },
          { actor: 'manager' },
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await ctx.request(
          `/purchase-approvals/${sub.approvalId}/decision`,
          { expectedVersion: 2, decision: 'REJECTED', reason: 'Quản lý từ chối đơn nhập để kiểm tra WF06' },
          { actor: 'manager' },
        )
      ).status,
      201,
    );

    const poAfterReject = (
      await ctx.db.query('SELECT status, approved_at FROM purchase_orders WHERE id = $1', [po.id])
    ).rows[0];
    assert.equal(poAfterReject.status, 'REJECTED');
    assert.equal(poAfterReject.approved_at, null);

    // 2) UC56 discount exception: Owner rejection preserves OPEN draft and still blocks over-limit checkout
    const draft = await (
      await ctx.request(
        '/pos/drafts',
        { items: [{ productId: acc.id, quantity: 1 }], manualDiscountAmount: '50000.00' },
        { actor: 'sales' },
      )
    ).json();
    assert.equal(draft.requiresApproval, true);
    const exc = await (
      await ctx.request(
        '/discount-exceptions',
        {
          draftId: draft.id,
          expectedVersion: draft.version,
          quoteHash: draft.quoteHash,
          reason: 'Thử xin giảm 50% tại quầy để kiểm tra từ chối WF06',
        },
        { actor: 'sales' },
      )
    ).json();
    const excDetail = await (
      await ctx.request(`/discount-exceptions/${exc.id}`, undefined, { actor: 'owner' })
    ).json();
    assert.equal(
      (
        await ctx.request(
          `/discount-exceptions/${exc.id}/decision`,
          { decision: 'REJECTED', expectedRevision: excDetail.revision, reason: 'Chủ cửa hàng từ chối giảm giá vượt mức' },
          { actor: 'owner' },
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await ctx.request(
          '/pos/orders',
          { draftId: draft.id, expectedVersion: draft.version, quoteHash: draft.quoteHash, paid: true, paymentMethod: 'CASH' },
          { actor: 'sales' },
        )
      ).status,
      409,
    );
  } finally {
    await ctx.app.close();
  }
});
