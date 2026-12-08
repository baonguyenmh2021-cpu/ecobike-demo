const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { setupWorkflowContext } = require('./helpers/workflow-fixture.cjs');

test('WF02 POS quick customer + promo + Owner discount exception + completion + invoice + warranty + UC52 parity', async () => {
  const ctx = await setupWorkflowContext(['sales', 'manager', 'owner', 'warehouse']);
  const prevSettings = (
    await ctx.db.query(
      "SELECT setting_key, setting_value FROM system_settings WHERE setting_key IN ('POS_DISCOUNT_LIMIT_AMOUNT','POS_DISCOUNT_LIMIT_PERCENT')",
    )
  ).rows;

  try {
    const { prod: bike, units } = await ctx.createVehicleProduct({ price: '10000000.00', cost: '7000000.00', quantity: 1 });
    const promo = await ctx.createAndActivatePromo([bike.id], {
      discountType: 'FIXED',
      discountValue: '500000.00',
      maxDiscount: null,
    });

    // Configure UC56 threshold explicitly via Owner
    const currentPolicy = await (await ctx.request('/discount-exceptions/policy', undefined, { actor: 'owner' })).json();
    assert.equal(
      (
        await ctx.request(
          '/discount-exceptions/policy',
          {
            maxAmount: '300000.00',
            maxPercent: '10.00',
            expectedMaxAmount: currentPolicy.maxAmount,
            expectedMaxPercent: currentPolicy.maxPercent,
            reason: 'WF02 configures POS discount threshold',
          },
          { actor: 'owner', method: 'PUT' },
        )
      ).status,
      200,
    );

    // UC24: sales creates quick counter customer
    const guestRes = await ctx.request(
      '/staff/customers',
      {
        fullName: 'Khách WF02 Quầy',
        phone: `090${Math.floor(1000000 + Math.random() * 8999999)}`,
        email: `wf02_${randomUUID().slice(0, 6)}@example.test`,
        reason: 'Khách mua xe trực tiếp tại quầy WF02',
      },
      { actor: 'sales' },
    );
    assert.equal(guestRes.status, 201);
    const guest = await guestRes.json();

    // UC21 + UC23: create POS draft with promo (500k) + manual discount (600k > 300k threshold -> requires Owner UC56)
    const draftRes = await ctx.request(
      '/pos/drafts',
      {
        customerId: guest.id,
        items: [{ productId: bike.id, quantity: 1 }],
        promotionCode: promo.code,
        manualDiscountAmount: '600000.00',
        note: 'Đơn tại quầy áp dụng combo và xin duyệt ngoại lệ giảm giá',
      },
      { actor: 'sales' },
    );
    assert.equal(draftRes.status, 201);
    const draft = await draftRes.json();
    assert.equal(draft.requiresApproval, true);

    // Draft must NOT reserve stock
    const invDuringDraft = (
      await ctx.db.query('SELECT quantity_on_hand, reserved_quantity FROM inventories WHERE product_id = $1', [bike.id])
    ).rows[0];
    assert.deepEqual(invDuringDraft, { quantity_on_hand: 1, reserved_quantity: 0 });

    // Submitting POS checkout before UC56 approval fails -> 409
    assert.equal(
      (
        await ctx.request(
          '/pos/orders',
          {
            draftId: draft.id,
            expectedVersion: draft.version,
            quoteHash: draft.quoteHash,
            paid: true,
            paymentMethod: 'CASH',
            vehicleAssignments: [{ productId: bike.id, vehicleUnitId: units[0].id }],
          },
          { actor: 'sales' },
        )
      ).status,
      409,
    );

    // UC56: submit exception & obtain independent Owner approval
    const excRes = await ctx.request(
      '/discount-exceptions',
      {
        draftId: draft.id,
        expectedVersion: draft.version,
        quoteHash: draft.quoteHash,
        reason: 'Khách thân thiết mua xe và phụ kiện đề nghị duyệt giảm giá quầy',
      },
      { actor: 'sales' },
    );
    assert.equal(excRes.status, 201);
    const exc = await excRes.json();
    const excDetail = await (
      await ctx.request(`/discount-exceptions/${exc.id}`, undefined, { actor: 'owner' })
    ).json();

    // Self-approval denied
    assert.equal(
      (
        await ctx.request(
          `/discount-exceptions/${exc.id}/decision`,
          { decision: 'APPROVED', expectedRevision: excDetail.revision, reason: 'Sales tự duyệt' },
          { actor: 'sales' },
        )
      ).status,
      403,
    );

    const approveRes = await ctx.request(
      `/discount-exceptions/${exc.id}/decision`,
      {
        decision: 'APPROVED',
        expectedRevision: excDetail.revision,
        reason: 'Chủ cửa hàng duyệt giảm giá ngoại lệ WF02',
      },
      { actor: 'owner' },
    );
    assert.equal(approveRes.status, 201);

    // Reload draft and complete POS order via BANK_TRANSFER + immediate invoice
    const approvedDraft = await (await ctx.request(`/pos/drafts/${draft.id}`, undefined, { actor: 'sales' })).json();
    const bankRef = `WF02POS_${randomUUID().slice(0, 8).toUpperCase()}`;
    const completeRes = await ctx.request(
      '/pos/orders',
      {
        draftId: approvedDraft.id,
        expectedVersion: approvedDraft.version,
        quoteHash: approvedDraft.quoteHash,
        paid: true,
        paymentMethod: 'BANK_TRANSFER',
        bankReference: bankRef,
        vehicleAssignments: [{ productId: bike.id, vehicleUnitId: units[0].id }],
        issueInvoice: true,
      },
      { actor: 'sales' },
    );
    assert.equal(completeRes.status, 201);
    const completed = await completeRes.json();
    assert.equal(completed.status, 'COMPLETED');
    assert.equal(completed.paymentStatus, 'PAID');
    assert.equal(completed.total, '8900000.00');
    assert.ok(completed.invoice?.id);
    assert.ok(completed.cashTransactionId);

    const dbState = (
      await ctx.db.query(
        `SELECT vu.status AS unit_status, w.id::text AS warranty_id, i.quantity_on_hand, c.cash_account
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         JOIN vehicle_units vu ON vu.id = oi.vehicle_unit_id
         JOIN inventories i ON i.product_id = oi.product_id
         JOIN cash_transactions c ON c.id = $2
         LEFT JOIN warranties w ON w.order_item_id = oi.id
         WHERE o.id = $1`,
        [completed.orderId, completed.cashTransactionId],
      )
    ).rows[0];
    assert.equal(dbState.unit_status, 'DELIVERED');
    assert.ok(dbState.warranty_id);
    assert.equal(dbState.quantity_on_hand, 0);
    assert.equal(dbState.cash_account, 'BANK');
  } finally {
    const map = new Map(prevSettings.map((r) => [r.setting_key, r.setting_value]));
    await ctx.db.query(
      "UPDATE system_settings SET setting_value = $1 WHERE setting_key = 'POS_DISCOUNT_LIMIT_AMOUNT'",
      [map.get('POS_DISCOUNT_LIMIT_AMOUNT') ?? '500000'],
    );
    await ctx.db.query(
      "UPDATE system_settings SET setting_value = $1 WHERE setting_key = 'POS_DISCOUNT_LIMIT_PERCENT'",
      [map.get('POS_DISCOUNT_LIMIT_PERCENT') ?? '10'],
    );
    await ctx.app.close();
  }
});

test('WF03 procurement to payment: UC47 supplier -> UC29 alert -> UC31 PO -> UC58 Owner approve -> send -> UC32 inbound -> UC27 QC -> UC40 debt -> UC41 pay -> UC53 ledger', async () => {
  const ctx = await setupWorkflowContext(['warehouse', 'manager', 'owner', 'accountant']);
  const period = (
    await ctx.db.query("SELECT to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS period")
  ).rows[0].period;
  const beforeBudget = await (await ctx.request(`/purchase-budgets/${period}`, undefined, { actor: 'owner' })).json();
  let adjustedBudget = false;

  try {
    // UC47: manager creates active supplier
    const supCode = `WF03SUP_${randomUUID().slice(0, 8).toUpperCase()}`;
    const supRes = await ctx.request(
      '/suppliers',
      { code: supCode, name: `Nhà cung cấp WF03 ${supCode}`, status: 'ACTIVE' },
      { actor: 'manager' },
    );
    assert.equal(supRes.status, 201);
    const supplier = await supRes.json();

    // Accessory starting at 2 vs min 5 -> ensure monthly budget allows high-value PO
    const acc = await ctx.createAccessoryProduct({ price: '15000000.00', cost: '10000000.00', quantity: 2, minQuantity: 5 });
    const requiredCap = ctx.money(ctx.cents(beforeBudget.used) + 12000000000n);
    const putBudget = await ctx.request(
      `/purchase-budgets/${period}`,
      {
        amount: requiredCap,
        expectedAmount: beforeBudget.allocated,
        reason: 'Cấp hạn mức kiểm thử WF03 giá trị lớn',
      },
      { actor: 'owner', method: 'PUT' },
    );
    assert.equal(putBudget.status, 200);
    adjustedBudget = true;

    // UC31: warehouse creates high-value PO (6 * 10,000,000 = 60,000,000 -> triggers UC58 Owner approval)
    const poRes = await ctx.request(
      '/purchase-orders',
      {
        supplierId: supplier.id,
        lines: [{ productId: acc.id, quantity: 6, unitCost: '10000000.00' }],
      },
      { actor: 'warehouse' },
    );
    assert.equal(poRes.status, 201);
    const po = await poRes.json();

    const submitRes = await ctx.request(
      `/purchase-orders/${po.id}/submit`,
      { expectedVersion: 1 },
      { actor: 'warehouse' },
    );
    assert.equal(submitRes.status, 201);
    const submitted = await submitRes.json();
    assert.equal(submitted.approvalUseCase, 'UC58');

    // UC58: Owner decides independently (Manager is 403)
    assert.equal(
      (
        await ctx.request(
          `/large-purchase-approvals/${submitted.approvalId}/decision`,
          { expectedVersion: 2, decision: 'APPROVED', reason: 'Quản lý thử duyệt vượt quyền' },
          { actor: 'manager' },
        )
      ).status,
      403,
    );
    const appRes = await ctx.request(
      `/large-purchase-approvals/${submitted.approvalId}/decision`,
      { expectedVersion: 2, decision: 'APPROVED', reason: 'Chủ cửa hàng duyệt đơn nhập lớn WF03' },
      { actor: 'owner' },
    );
    assert.equal(appRes.status, 201);

    // UC31 manual supplier send
    const sendRes = await ctx.request(
      `/purchase-orders/${po.id}/supplier-send`,
      {
        expectedVersion: 3,
        channel: 'EMAIL',
        reference: `WF03SEND_${randomUUID().slice(0, 8)}`,
        evidenceUrl: 'https://evidence.example.test/wf03-po-send',
        sentAt: new Date().toISOString(),
      },
      { actor: 'warehouse' },
    );
    assert.equal(sendRes.status, 201);
    const sentPo = await sendRes.json();

    // UC32 inbound shipment arrival (never receives stock by itself)
    const carrier = (await ctx.db.query("SELECT id::text AS id FROM carriers WHERE status='ACTIVE' ORDER BY id LIMIT 1")).rows[0];
    const inShipRes = await ctx.request(
      '/shipments',
      {
        shipmentType: 'INBOUND',
        sourceId: po.id,
        carrierId: carrier.id,
        trackingCode: `WF03IN_${randomUUID().slice(0, 8)}`,
      },
      { actor: 'warehouse' },
    );
    assert.equal(inShipRes.status, 201);
    const inShip = await inShipRes.json();
    assert.equal(
      (
        await ctx.request(
          `/shipments/${inShip.shipmentId}`,
          {
            expectedStatus: 'PENDING',
            status: 'HANDED_OVER',
            proofUrl: 'https://evidence.example.test/wf03-handover',
          },
          { actor: 'warehouse', method: 'PATCH' },
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await ctx.request(
          `/shipments/${inShip.shipmentId}`,
          {
            expectedStatus: 'HANDED_OVER',
            status: 'PARTIALLY_DELIVERED',
            proofUrl: 'https://evidence.example.test/wf03-partial-arrive',
          },
          { actor: 'warehouse', method: 'PATCH' },
        )
      ).status,
      200,
    );

    // UC27: partial receipt with mixed QC (4 received: 2 accepted, 1 rejected, 1 pending -> qty 6, quarantine 2, available 4 < min 5!)
    const poDetail = await (await ctx.request(`/purchase-orders/${po.id}`, undefined, { actor: 'warehouse' })).json();
    const rcRes = await ctx.request(
      '/goods-receipts',
      {
        purchaseOrderId: po.id,
        expectedVersion: sentPo.version,
        lines: [
          {
            purchaseOrderItemId: poDetail.lines[0].id,
            received: 4,
            accepted: 2,
            rejected: 1,
            pending: 1,
            note: 'Đợt 1 kiểm tra nhập kho hỗn hợp QC',
            vehicles: [],
          },
        ],
      },
      { actor: 'warehouse' },
    );
    assert.equal(rcRes.status, 201);
    const receipt = await rcRes.json();

    // Complete remaining pending QC -> resolves low-stock if available >= minQuantity (2 + 3 = 5!)
    const rcItem = (
      await ctx.db.query('SELECT id::text AS id FROM goods_receipt_items WHERE goods_receipt_id = $1', [receipt.id])
    ).rows[0];
    const qcRes = await ctx.request(
      `/goods-receipts/${receipt.id}/qc`,
      {
        itemId: rcItem.id,
        expectedPending: 1,
        accepted: 1,
        rejected: 0,
        note: 'Hoàn tất QC bổ sung cho chiếc chờ kiểm định',
        vehicles: [],
      },
      { actor: 'warehouse' },
    );
    assert.equal(qcRes.status, 201);

    // UC40: Accountant verifies receipt liability matches only QC-accepted value (3 * 10,000,000 = 30,000,000.00)
    const debtCtx = await (await ctx.request(`/goods-receipts/${receipt.id}/supplier-debt`, undefined, { actor: 'accountant' })).json();
    assert.equal(debtCtx.acceptedValue, '30000000.00');
    const confirmDebtRes = await ctx.request(
      `/goods-receipts/${receipt.id}/supplier-debt`,
      {
        expectedSnapshot: debtCtx.snapshot,
        expectedDebtTotal: null,
        reference: `WF03INV_${randomUUID().slice(0, 8)}`,
        evidenceUrl: 'https://evidence.example.test/wf03-supplier-doc',
        dueAt: null,
        reason: 'Kế toán đối chiếu chứng từ nhận hàng đạt QC WF03',
      },
      { actor: 'accountant' },
    );
    assert.equal(confirmDebtRes.status, 201);
    const debt = await confirmDebtRes.json();
    assert.equal(debt.totalAmount, '30000000.00');

    // UC41: Accountant records partial supplier payment linked to BANK cash ledger
    const payDebtRes = await ctx.request(
      `/debts/${debt.debtId}/payments`,
      { amount: '10000000.00', cashAccount: 'BANK' },
      { actor: 'accountant' },
    );
    assert.equal(payDebtRes.status, 201);
    const paidDebt = await (await ctx.request(`/debts/${debt.debtId}/source`, undefined, { actor: 'accountant' })).json();
    assert.equal(paidDebt.state, 'MATCHED');

    // UC53: Inventory report reconciles physical (6), quarantine (1), available (5), incoming/ledger (6)
    const invRepRes = await ctx.request(
      `/reports/inventory/${acc.id}?from=2000-01-01&to=2099-01-01`,
      undefined,
      { actor: 'manager' },
    );
    assert.equal(invRepRes.status, 200);
    const invEntry = (await invRepRes.json()).entries[0];
    assert.equal(invEntry.onHand, 6);
    assert.equal(invEntry.quarantine, 1);
    assert.equal(invEntry.available, '5');
    assert.equal(invEntry.ledgerMatches, true);
  } finally {
    if (adjustedBudget) {
      const nowBudget = await (await ctx.request(`/purchase-budgets/${period}`, undefined, { actor: 'owner' })).json();
      if (beforeBudget.allocated !== null && ctx.cents(beforeBudget.allocated) >= ctx.cents(nowBudget.used)) {
        await ctx.request(
          `/purchase-budgets/${period}`,
          {
            amount: beforeBudget.allocated,
            expectedAmount: nowBudget.allocated,
            reason: 'Khôi phục ngân sách sau khi kiểm thử WF03',
          },
          { actor: 'owner', method: 'PUT' },
        );
      }
    }
    await ctx.app.close();
  }
});
