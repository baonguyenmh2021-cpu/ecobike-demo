const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { setupWorkflowContext } = require('./helpers/workflow-fixture.cjs');

test('WF04 end-to-end warranty & repair chain: sale -> UC18 lookup -> UC17 claim -> UC33 intake -> UC34 assess -> UC57 Owner exception -> UC35 linked repair -> UC36 spare parts -> UC37 progress', async () => {
  const ctx = await setupWorkflowContext(['sales', 'tech', 'owner', 'warehouse', 'user']);
  try {
    const { prod, units } = await ctx.createVehicleProduct({ price: '12000000.00', cost: '8000000.00', quantity: 1 });
    const part = await ctx.createAccessoryProduct({ price: '250000.00', cost: '120000.00', quantity: 5, minQuantity: 2 });
    const custId = (
      await ctx.db.query(
        "SELECT c.id::text AS id FROM customers c JOIN users u ON u.id = c.user_id WHERE u.username = 'demo_user'",
      )
    ).rows[0].id;

    // Complete POS sale to activate real warranty snapshot
    const draft = await (
      await ctx.request(
        '/pos/drafts',
        { customerId: custId, items: [{ productId: prod.id, quantity: 1 }], manualDiscountAmount: '0.00' },
        { actor: 'sales' },
      )
    ).json();
    const posRes = await ctx.request(
      '/pos/orders',
      {
        draftId: draft.id,
        expectedVersion: draft.version,
        quoteHash: draft.quoteHash,
        paid: true,
        paymentMethod: 'CASH',
        issueInvoice: true,
        vehicleAssignments: [{ productId: prod.id, vehicleUnitId: units[0].id }],
      },
      { actor: 'sales' },
    );
    assert.equal(posRes.status, 201);

    // Move warranty expiry into the past so UC34 must assess INELIGIBLE and escalate UC57
    await ctx.db.query(
      'UPDATE warranties SET start_date = CURRENT_DATE - 500, end_date = CURRENT_DATE - 30, battery_warranty_end = CURRENT_DATE - 30, motor_warranty_end = CURRENT_DATE - 30 WHERE vehicle_unit_id = $1',
      [units[0].id],
    );

    // UC18: verified customer views warranty & snapshot
    const lookupRes = await ctx.request(
      `/warranties/lookup?frameNumber=${encodeURIComponent(units[0].frame_number)}`,
      undefined,
      { actor: 'user', key: false },
    );
    assert.equal(lookupRes.status, 200);
    assert.equal((await lookupRes.json()).vehicle.frameNumber, units[0].frame_number);

    // UC17: submit warranty claim
    const claimRes = await ctx.request(
      '/warranty-requests',
      { frameNumber: units[0].frame_number, description: 'Sạc pin ngắt đột ngột dù đèn báo vẫn sáng' },
      { actor: 'user' },
    );
    assert.equal(claimRes.status, 201);
    const claim = await claimRes.json();

    // UC33: technician verifies vehicle intake
    assert.equal(
      (
        await ctx.request(
          `/warranty-requests/${claim.id}/receive`,
          { verified: true, frameNumber: units[0].frame_number, condition: 'Xe sạch sẽ, còn tem khung' },
          { actor: 'tech' },
        )
      ).status,
      201,
    );

    // UC34: technician evaluates INELIGIBLE against expired snapshot
    assert.equal(
      (
        await ctx.request(
          `/warranty-requests/${claim.id}/assessment`,
          {
            eligible: false,
            componentScope: 'BATTERY',
            evidence: 'Áp pin tụt dưới ngưỡng 36V sau test tải',
            reason: 'Chính sách bảo hành đã hết hạn 30 ngày theo ngày bàn giao',
          },
          { actor: 'tech', method: 'PATCH' },
        )
      ).status,
      200,
    );

    // Free repair before UC57 exception approval is refused -> 409
    assert.equal(
      (
        await ctx.request(
          '/repairs',
          { warrantyRequestId: claim.id, isWarranty: true, diagnosis: 'Thử lập phiếu bảo hành chưa duyệt' },
          { actor: 'tech' },
        )
      ).status,
      409,
    );

    // UC57: escalate warranty exception -> independent Owner approves STORE_ABSORBED
    const escRes = await ctx.request(
      `/warranty-requests/${claim.id}/exception`,
      {
        reason: 'Đề xuất hỗ trợ ngoại lệ đổi cụm sạc cho khách thân thiết',
        estimatedCost: '500000.00',
        costResponsibility: 'STORE_ABSORBED',
      },
      { actor: 'tech' },
    );
    assert.equal(escRes.status, 201);
    const esc = await escRes.json();

    assert.equal(
      (
        await ctx.request(
          `/after-sales-exceptions/${esc.approvalId}/decision`,
          {
            decision: 'APPROVED',
            costResponsibility: 'STORE_ABSORBED',
            reason: 'Chủ cửa hàng duyệt hỗ trợ chi phí ngoại lệ WF04',
            evidence: 'Phiếu kiểm tra kỹ thuật cụm sạc WF04',
          },
          { actor: 'owner' },
        )
      ).status,
      201,
    );

    // UC35: technician opens linked repair ticket now that UC57 is APPROVED
    const repRes = await ctx.request(
      '/repairs',
      {
        warrantyRequestId: claim.id,
        isWarranty: true,
        diagnosis: 'Thay mới cụm bộ sạc và giắc kết nối theo ngoại lệ đã duyệt',
      },
      { actor: 'tech' },
    );
    assert.equal(repRes.status, 201);
    const ticket = await repRes.json();
    assert.equal(ticket.status, 'IN_PROGRESS');
    assert.equal(ticket.warrantyRequestId, claim.id);

    // UC36: issue 3 parts, return 1 unused part -> net 2 parts deducted & ledger matches
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/parts`,
          { productId: part.id, quantity: 3, chargeParty: 'STORE' },
          { actor: 'tech' },
        )
      ).status,
      201,
    );
    assert.equal(
      (
        await ctx.request(
          `/repairs/${ticket.id}/parts/return`,
          { productId: part.id, quantity: 1, note: 'Hoàn lại 1 phụ tùng chưa dùng WF04' },
          { actor: 'tech' },
        )
      ).status,
      201,
    );

    // UC37: update progress through QC_DONE -> READY -> DELIVERED
    for (const step of [
      { status: 'IN_PROGRESS', note: 'Hoàn tất thay thế linh kiện', oldComponentSerial: 'CHG-OLD-01', newComponentSerial: 'CHG-NEW-02' },
      { status: 'QC_DONE', note: 'Kiểm tra điện áp ổn định sau 30 phút chạy thử' },
      { status: 'READY', note: 'Xe sẵn sàng bàn giao lại cho khách' },
      { status: 'DELIVERED', note: 'Khách đã nhận lại xe hoàn tất WF04' },
    ]) {
      const progRes = await ctx.request(`/repairs/${ticket.id}/progress`, step, { actor: 'tech' });
      assert.equal(progRes.status, 201);
    }

    const detail = await (await ctx.request(`/repairs/${ticket.id}`, undefined, { actor: 'tech' })).json();
    assert.equal(detail.status, 'DELIVERED');
    assert.equal(detail.totalCost, '240000.00');
    assert.equal(detail.warrantyRequest.approvalStatus, 'APPROVED');

    const ledgerCheck = (
      await ctx.db.query(
        `SELECT i.quantity_on_hand, COALESCE(SUM(sm.signed_qty), 0)::int AS ledger_sum
         FROM inventories i
         JOIN stock_movements sm ON sm.product_id = i.product_id
         WHERE i.product_id = $1
         GROUP BY i.quantity_on_hand`,
        [part.id],
      )
    ).rows[0];
    assert.equal(ledgerCheck.quantity_on_hand, 3);
    assert.equal(ledgerCheck.ledger_sum, 3);
  } finally {
    await ctx.app.close();
  }
});
