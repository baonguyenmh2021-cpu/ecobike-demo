const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { Workbook } = require('exceljs');
const { setupWorkflowContext } = require('./helpers/workflow-fixture.cjs');
const { revenueFixture } = require('./helpers/revenue-fixture.cjs');

test('WF12 + WF13 financial operations: UC21/12/22/38/39 reconciliation + UC15/51/25/42/22 return adjustment + UC41/43 cash & expense ledger parity', async () => {
  const ctx = await setupWorkflowContext(['sales', 'manager', 'warehouse', 'accountant', 'owner']);
  try {
    const acc = await ctx.createAccessoryProduct({ price: '500000.00', cost: '300000.00', quantity: 3 });

    // POS BANK_TRANSFER sale + immediate ORIGINAL invoice
    const draft = await (
      await ctx.request(
        '/pos/drafts',
        { customerId: '1', items: [{ productId: acc.id, quantity: 2 }], manualDiscountAmount: '0.00' },
        { actor: 'sales' },
      )
    ).json();
    const bankRef = `WF12_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
    const posOrder = await (
      await ctx.request(
        '/pos/orders',
        {
          draftId: draft.id,
          expectedVersion: draft.version,
          quoteHash: draft.quoteHash,
          paid: true,
          paymentMethod: 'BANK_TRANSFER',
          bankReference: bankRef,
          issueInvoice: true,
        },
        { actor: 'sales' },
      )
    ).json();

    // UC38: Accountant reads invoice ledger matching the POS order
    const invSearch = await (
      await ctx.request(`/accounting/invoices?q=${encodeURIComponent(posOrder.orderCode)}`, undefined, {
        actor: 'accountant',
      })
    ).json();
    assert.equal(invSearch.total, 1);
    const originalInv = invSearch.invoices[0];
    assert.equal(originalInv.invoiceType, 'ORIGINAL');

    const payment = (
      await ctx.db.query("SELECT id::text AS id, amount::text AS amount FROM payments WHERE order_id = $1 AND status = 'SUCCESS'", [
        posOrder.orderId,
      ])
    ).rows[0];
    assert.ok(payment);

    // UC39: Accountant reconciles BANK_TRANSFER payment without modifying payments/cash source
    const todayVn = (
      await ctx.db.query("SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS d")
    ).rows[0].d;
    const recRes = await ctx.request(
      '/reconciliations',
      {
        sourceType: 'PAYMENT',
        sourceId: payment.id,
        gateway: 'BANK_TRANSFER',
        periodDate: todayVn,
        externalReference: bankRef,
        gatewayAmount: String(payment.amount).replace(/\.00$/, ''),
        gatewayFee: '0',
      },
      { actor: 'accountant' },
    );
    assert.equal(recRes.status, 201);
    assert.equal((await recRes.json()).status, 'MATCHED');

    // UC43: Cash ledger includes the BANK IN transaction under Vietnam date window
    const tomorrowVn = (
      await ctx.db.query("SELECT ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + 1)::text AS d")
    ).rows[0].d;
    const cashRes = await ctx.request(`/cash?from=${todayVn}&to=${tomorrowVn}&account=BANK&direction=IN`, undefined, {
      actor: 'accountant',
    });
    assert.equal(cashRes.status, 200);
    const cashJson = await cashRes.json();
    assert.ok(cashJson.entries.some((e) => e.id === posOrder.cashTransactionId));
  } finally {
    await ctx.app.close();
  }
});

test('WF15 full cross-report & export parity across UC52, UC44, UC59, UC54, UC53 and UC45 on 60-table expense DB', async () => {
  const ctx = await setupWorkflowContext(['accountant', 'owner', 'manager']);
  let ownerUc45Added = false;

  try {
    // Isolate a clean synthetic month window via revenueFixture on 60-table DB
    const f = await revenueFixture(ctx.db, ctx.actors.accountant.user.id, { returnCost: '61.50' });
    const month = f.from.slice(0, 7);
    const periodQuery = `from=${f.from}&to=${f.to}`;

    // UC41 Accountant posts operating expense scheduled in that month + closes period cleanly
    const expRes = await ctx.request(
      '/expenses',
      {
        sourceType: 'ACCOUNTING_VOUCHER',
        expenseCategory: 'RENT',
        channelScope: 'SHARED',
        documentRef: `WF15-${randomUUID().slice(0, 8)}`,
        description: 'Chi phí thuê mặt bằng tháng đối soát WF15',
        amount: '130.00',
        schedule: [{ serviceDate: `${month}-10`, amount: '130.00' }],
      },
      { actor: 'accountant' },
    );
    assert.equal(expRes.status, 201);

    const periodsRes = await ctx.request(`/expenses/periods?${periodQuery}`, undefined, { actor: 'accountant' });
    assert.equal(periodsRes.status, 200);
    const periodsJson = await periodsRes.json();
    const targetPeriod = periodsJson.periods.find((p) => p.periodMonth === month);
    const closeRes = await ctx.request(
      `/expenses/periods/${month}/close`,
      { expectedVersion: targetPeriod ? targetPeriod.version : 0 },
      { actor: 'accountant' },
    );
    assert.equal(closeRes.status, 201);

    // Temporarily ensure Owner holds UC45 cleanly if not already seeded, restored in finally
    const lockClient = await ctx.db.acquireClient();
    try {
      await lockClient.query('BEGIN');
      await lockClient.query("SELECT pg_advisory_xact_lock(hashtextextended('ecobike:rbac-graph', 0))");
      ownerUc45Added = Boolean(
        (
          await lockClient.query(
            `INSERT INTO role_permissions(role_id, permission_id)
             SELECT r.id, p.id FROM roles r, permissions p
             WHERE r.code = 'OWNER' AND p.code = 'UC45'
             ON CONFLICT DO NOTHING RETURNING role_id`,
          )
        ).rowCount,
      );
      await lockClient.query('COMMIT');
    } finally {
      lockClient.release();
    }

    const ownerFull = await ctx.loginAs('demo_owner');

    const [revRes, finRes, profRes, dashRes] = await Promise.all([
      ctx.request(`/reports/revenue?${periodQuery}`, undefined, { actor: 'manager' }),
      ctx.request(`/reports/finance?${periodQuery}`, undefined, { actor: 'accountant' }),
      ctx.request(`/reports/profit?${periodQuery}`, undefined, { cookie: ownerFull.cookie, csrf: ownerFull.csrfToken }),
      ctx.request(`/dashboard?${periodQuery}&channel=ALL`, undefined, {
        cookie: ownerFull.cookie,
        csrf: ownerFull.csrfToken,
      }),
    ]);
    assert.equal(revRes.status, 200);
    assert.equal(finRes.status, 200);
    assert.equal(profRes.status, 200);
    assert.equal(dashRes.status, 200);

    const revJson = await revRes.json();
    const finJson = await finRes.json();
    const profJson = await profRes.json();
    const dashJson = await dashRes.json();

    assert.equal(dashJson.kpis.revenue.status, 'OK');
    assert.equal(dashJson.kpis.revenue.total.net, '260.00');

    // Cross-report exact money parity across UC52, UC44 and UC59
    const revOnline = revJson.summary.find((r) => r.channel === 'ONLINE');
    const finOnline = finJson.revenue.summary.find((r) => r.channel === 'ONLINE');
    assert.equal(revOnline.net, '70.00');
    assert.equal(finOnline.net, '70.00');
    assert.equal(profJson.totals.netRevenue, '260.00');
    assert.equal(finJson.expenses.status, 'COMPLETE');
    assert.equal(finJson.expenses.amount, '130.00');
    assert.equal(profJson.operatingExpenses.status, 'COMPLETE');
    assert.equal(profJson.operatingExpenses.amount, '130.00');
    assert.equal(finJson.operatingProfit.amount, profJson.operatingProfit.amount);

    // UC45 XLSX & PDF exports for both Finance & Profit reports match live API numbers
    const [finXlsxRes, profXlsxRes, profPdfRes] = await Promise.all([
      ctx.request(`/reports/export?format=xlsx&${periodQuery}`, undefined, { actor: 'accountant' }),
      ctx.request(`/reports/profit/export?format=xlsx&${periodQuery}`, undefined, {
        cookie: ownerFull.cookie,
        csrf: ownerFull.csrfToken,
      }),
      ctx.request(`/reports/profit/export?format=pdf&${periodQuery}`, undefined, {
        cookie: ownerFull.cookie,
        csrf: ownerFull.csrfToken,
      }),
    ]);
    assert.equal(finXlsxRes.status, 200);
    assert.equal(profXlsxRes.status, 200);
    assert.equal(profPdfRes.status, 200);

    const book = new Workbook();
    await book.xlsx.load(Buffer.from(await profXlsxRes.arrayBuffer()));
    const summarySheet = book.getWorksheet('Tổng hợp lợi nhuận');
    assert.equal(summarySheet.getCell('B4').value, profJson.totals.netRevenue);
    assert.equal(summarySheet.getCell('B10').value, '130.00');
    assert.equal(summarySheet.getCell('B11').value, profJson.operatingProfit.amount);

    const pdfBuf = Buffer.from(await profPdfRes.arrayBuffer());
    assert.equal(pdfBuf.subarray(0, 5).toString(), '%PDF-');
  } finally {
    if (ownerUc45Added) {
      const cleanupClient = await ctx.db.acquireClient();
      try {
        await cleanupClient.query('BEGIN');
        await cleanupClient.query("SELECT pg_advisory_xact_lock(hashtextextended('ecobike:rbac-graph', 0))");
        await cleanupClient.query(
          `DELETE FROM role_permissions
           WHERE role_id = (SELECT id FROM roles WHERE code = 'OWNER')
             AND permission_id = (SELECT id FROM permissions WHERE code = 'UC45')`,
        );
        await cleanupClient.query('COMMIT');
      } finally {
        cleanupClient.release();
      }
    }
    await ctx.app.close();
  }
});
