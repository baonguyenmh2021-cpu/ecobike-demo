const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { Workbook } = require('exceljs');
const { setup } = require('./helpers/stock-count-fixture.cjs');
const { revenueFixture } = require('./helpers/revenue-fixture.cjs');

function addMonths(monthStr, delta) {
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function loginCustom(base, identifier, password = 'Demo@1234') {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  const me = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
  return { cookie, ...me };
}

test('Stage 5B expenses 60-table storage, RBAC/actor gates, accrual allocation, closure immutability & UC44/UC59/UC45 parity', async (t) => {
  const c = await setup();
  try {
    // Verify test DB actually runs the 60-table migration.
    const tables = await c.db.query(
      `SELECT count(*)::int AS count
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    assert.equal(tables.rows[0].count, 60);

    const f1 = await revenueFixture(c.db, c.actors.accountant.user.id, { returnCost: '61.50' });
    const f2 = await revenueFixture(c.db, c.actors.accountant.user.id, { returnCost: '61.50' });
    const f3 = await revenueFixture(c.db, c.actors.accountant.user.id, { returnCost: '61.50' });

    const m1 = f1.from.slice(0, 7); // ONLINE=90 sale / -20 return => 70 net; POS=190 sale => 190 net
    const m2 = f1.to.slice(0, 7);   // empty month (0 online, 0 pos weights)
    const f2m1 = f2.from.slice(0, 7);
    const f2m2 = f2.to.slice(0, 7);
    const f3m1 = f3.from.slice(0, 7);
    const f3m2 = f3.to.slice(0, 7);

    const acct = c.actors.accountant;
    const owner = await loginCustom(c.base, 'demo_owner');

    const postAs = (actor, path, body, options = {}) =>
      fetch(`${c.base}${path}`, {
        method: 'POST',
        headers: {
          cookie: actor.cookie,
          'content-type': 'application/json',
          'idempotency-key': options.key ?? randomUUID(),
          'x-csrf-token': options.csrf ?? actor.csrfToken,
        },
        body: JSON.stringify(body),
      });

    await t.test('actor, role, session, CSRF, permissions and payload validations reject unauthorized or malformed requests', async () => {
      const samplePayload = {
        sourceType: 'ACCOUNTING_VOUCHER',
        expenseCategory: 'RENT',
        channelScope: 'SHARED',
        documentRef: `HD-${randomUUID().slice(0, 8)}`,
        description: 'Thuê kho tháng kiểm thử phân quyền',
        amount: '100.00',
        schedule: [{ serviceDate: `${m1}-05`, amount: '100.00' }],
      };

      // Unauthenticated reads/writes
      assert.equal((await fetch(`${c.base}/expenses`)).status, 401);
      assert.equal((await fetch(`${c.base}/expenses`, { method: 'POST' })).status, 401);

      // Missing/invalid CSRF
      const badCsrfRes = await postAs(acct, '/expenses', samplePayload, { csrf: 'wrong-csrf' });
      assert.equal(badCsrfRes.status, 403);

      // Warehouse / Manager / User cannot read or write
      for (const roleName of ['warehouse', 'manager', 'user']) {
        assert.equal((await c.request(`/expenses?from=${f1.from}&to=${f1.to}`, undefined, { actor: roleName })).status, 403);
        assert.equal((await postAs(c.actors[roleName], '/expenses', samplePayload)).status, 403);
      }

      // Owner CAN read GET /expenses & GET /expenses/periods (via UC59), NEVER write (even if granted UC41 via RBAC)
      assert.equal((await c.request(`/expenses?from=${f1.from}&to=${f1.to}`, undefined, { actor: 'owner' })).status, 200);
      assert.equal((await c.request(`/expenses/periods?from=${f1.from}&to=${f1.to}`, undefined, { actor: 'owner' })).status, 200);
      assert.equal((await postAs(owner, '/expenses', samplePayload)).status, 403);

      // Non-FULL limited session (PASSWORD_CHANGE_ONLY) cannot read or write expenses.
      const passHash = (
        await c.db.query('SELECT password_hash FROM users WHERE id = $1', [acct.user.id])
      ).rows[0].password_hash;
      const acctRoleId = (
        await c.db.query("SELECT id FROM roles WHERE code = 'ACCOUNTANT'")
      ).rows[0].id;
      const limitedUser = await c.db.query(
        `INSERT INTO users(username, role_id, password_hash, status, must_change_password, temporary_password_expires_at)
         VALUES ($1, $2, $3, 'ACTIVE', true, clock_timestamp() + interval '1 hour')
         RETURNING id::text AS id, username`,
        [`lim_${randomUUID().slice(0, 8)}`, acctRoleId, passHash],
      );
      const limitedActor = await loginCustom(c.base, limitedUser.rows[0].username);
      assert.equal(limitedActor.sessionScope, 'PASSWORD_CHANGE_ONLY');
      assert.equal(
        (await fetch(`${c.base}/expenses?from=${f1.from}&to=${f1.to}`, {
          headers: { cookie: limitedActor.cookie },
        })).status,
        403,
      );
      assert.equal((await postAs(limitedActor, '/expenses', samplePayload)).status, 403);

      // Account having UC44/UC52/UC59 but NOT UC41 still denied POST /expenses
      const customCode = `TEST_READ_ONLY_${randomUUID().slice(0, 6).toUpperCase()}`;
      const customRole = await c.db.query(
        `INSERT INTO roles(code, name) VALUES ($1, $1) RETURNING id`,
        [customCode],
      );
      await c.db.query(
        `INSERT INTO role_permissions(role_id, permission_id)
         SELECT $1, id FROM permissions WHERE code IN ('UC44', 'UC52', 'UC59')`,
        [customRole.rows[0].id],
      );
      const customUser = await c.db.query(
        `INSERT INTO users(username, role_id, password_hash, status)
         VALUES ($1, $2, $3, 'ACTIVE')
         RETURNING id::text AS id, username`,
        [`u_${randomUUID().slice(0, 8)}`, customRole.rows[0].id, passHash],
      );
      const noUc41Actor = await loginCustom(c.base, customUser.rows[0].username);
      assert.equal((await postAs(noUc41Actor, '/expenses', samplePayload)).status, 403);

      // Malformed schedule sum / non-positive / unsafe evidenceUrl / missing sourceId for external sourceType
      assert.equal(
        (
          await postAs(acct, '/expenses', {
            ...samplePayload,
            amount: '100.00',
            schedule: [{ serviceDate: `${m1}-05`, amount: '99.00' }],
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await postAs(acct, '/expenses', {
            ...samplePayload,
            evidenceUrl: 'javascript:alert(1)',
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await postAs(acct, '/expenses', {
            ...samplePayload,
            sourceType: 'SUPPLIER_BILL',
          })
        ).status,
        400,
      );
    });

    await t.test('accrual vs cash timing, multi-month prepaid schedule, idempotency, duplicate source & standalone cash OUT protection', async () => {
      // Before confirming any expense in f1: standalone POSTED cash_transactions OUT must NEVER create expense!
      const standaloneKey = `OUT-${randomUUID()}`;
      const standaloneSourceId = Math.floor(Math.random() * 900000000) + 100000;
      await c.db.query(
        `INSERT INTO cash_transactions(txn_type, amount, txn_date, cash_account, source_type, source_id, operation_key, status, created_by)
         VALUES ('OUT', '50.00', $1, 'BANK', 'EXPENSE_VOUCHER', $2, $3, 'POSTED', $4)`,
        [f1.instant(7), standaloneSourceId, standaloneKey, acct.user.id],
      );

      const preFin = await (
        await c.request(`/reports/finance?from=${f1.from}&to=${f1.to}`, undefined, { actor: 'accountant' })
      ).json();
      assert.equal(preFin.expenses.status, 'OPEN_PERIOD_UNCLOSED');
      assert.equal(preFin.expenses.amount, null);
      assert.equal(preFin.operatingProfit.status, 'INCOMPLETE_EXPENSES');
      assert.equal(preFin.operatingProfit.amount, null);

      // Confirm accrual prepaid rent (600.00 across m1 and m2: 280.00 in m1 using f1 sales, 320.00 in empty m2)
      // Wait: using no cash payment in m1 proves accrual expense works independently of cash outflow!
      const sourceId = String(Math.floor(Math.random() * 900000000) + 100000);
      const idempKey = randomUUID();
      const body = {
        sourceType: 'RENT_CONTRACT',
        sourceId,
        sourceLine: 'PREPAID-1',
        expenseCategory: 'RENT',
        channelScope: 'SHARED',
        documentRef: `HD-THUE-${m1}`,
        evidenceUrl: '/assets/images/product-placeholder.webp',
        description: 'Tiền thuê cửa hàng trả trước phân bổ 2 tháng',
        amount: '600.00',
        schedule: [
          { serviceDate: `${m1}-10`, amount: '280.00' },
          { serviceDate: `${m2}-10`, amount: '320.00' },
        ],
      };

      const createRes = await postAs(acct, '/expenses', body, { key: idempKey });
      assert.equal(createRes.status, 201);
      const created = await createRes.json();
      assert.equal(created.amount, '600.00');
      assert.equal(created.allocations.length, 2);

      // Idempotent replay with same key & same payload returns same voucher; different payload => 409
      const replayRes = await postAs(acct, '/expenses', body, { key: idempKey });
      assert.equal(replayRes.status, 201);
      assert.equal((await replayRes.json()).id, created.id);

      const conflictKeyRes = await postAs(
        acct,
        '/expenses',
        { ...body, documentRef: 'CHANGED-REF' },
        { key: idempKey },
      );
      assert.equal(conflictKeyRes.status, 409);

      // Duplicate (sourceType, sourceId, sourceLine) with NEW key => 409 Conflict
      const dupSourceRes = await postAs(acct, '/expenses', body);
      assert.equal(dupSourceRes.status, 409);

      // Inspect m1 in UC44 & UC59 (using SALE weights 90 ONLINE vs 190 POS => total 280, exact 90.00 / 190.00!)
      const m1Fin = await (
        await c.request(`/reports/finance?from=${f1.from}&to=${f1.to}&channel=ALL`, undefined, {
          actor: 'accountant',
        })
      ).json();
      assert.equal(m1Fin.expenses.status, 'PROVISIONAL');
      assert.equal(m1Fin.expenses.amount, '280.00');
      assert.equal(m1Fin.expenses.onlineAmount, '90.00');
      assert.equal(m1Fin.expenses.posAmount, '190.00');
      assert.equal(m1Fin.expenses.unallocatedAmount, '0.00');
      // Gross profit of f1 is 75.50 (260.00 net revenue - 184.50 net cogs) => operatingProfit = 75.50 - 280.00 = -204.50!
      assert.equal(m1Fin.operatingProfit.status, 'PROVISIONAL');
      assert.equal(m1Fin.operatingProfit.amount, '-204.50');
      assert.equal(m1Fin.complete, false);

      // Partial-day range inside m1 (f1.from .. m1-15) MUST still use FULL calendar month m1 SALE weights (90 vs 190)!
      const partialRes = await c.request(
        `/reports/profit?from=${f1.from}&to=${m1}-15&channel=ONLINE`,
        undefined,
        { actor: 'owner' },
      );
      assert.equal(partialRes.status, 200);
      const partialProfit = await partialRes.json();
      assert.equal(partialProfit.operatingExpenses.amount, '90.00');

      // Check empty month m2 (zero weights => UNALLOCATED store expense, channel ONLINE becomes PROVISIONAL/UNALLOCATED)
      const m2End = `${addMonths(m2, 1)}-01`;
      const m2Fin = await (
        await c.request(`/reports/finance?from=${m2}-01&to=${m2End}&channel=ALL`, undefined, {
          actor: 'accountant',
        })
      ).json();
      assert.equal(m2Fin.expenses.amount, '320.00');
      assert.equal(m2Fin.expenses.unallocatedAmount, '320.00');
      assert.equal(m2Fin.expenses.hasUnallocated, true);
    });

    await t.test('1-cent rounding residual, concurrent closing/writing, closed-period immutability & OPEN-month adjustment', async () => {
      // Clear out f2 weights except equal 100 ONLINE and 100 POS net SALES (note f2 default fixture created 100 online + 200 pos, add another 100 ONLINE so online=190, pos=190!)
      await f2.order('ONLINE', f2.instant(8), '100.00', f2.instant(7));
      // Now in f2m1: ONLINE gross-order-discount SALE = 90 + 90 = 180? Wait each order had discount 10 => (100-10)+(100-10)=180 vs POS=190.
      // Let's check exact weights from /expenses/periods instead, OR add POS 90 and ONLINE 100 to guarantee exact equal! Wait: even simpler, add POS 100 (net 90 -> total 190+90=280) and two ONLINE 100 (net 90 -> 90+90+90=270? No, 100+100 ONLINE with discount=0? revenueFixture sets discount_amount=10 in SQL. So add one more ONLINE '110.00' (110-10=100) => wait: first ONLINE was 90, +90 + 100 = 280! And POS=190 + 100 (100-10=90) => POS=280! Equal 280 vs 280!)
      await f2.order('ONLINE', f2.instant(9), '110.00', f2.instant(8));
      await f2.order('POS', f2.instant(10), '100.00', f2.instant(9));

      const oddExpenseRes = await postAs(acct, '/expenses', {
        sourceType: 'ACCOUNTING_VOUCHER',
        expenseCategory: 'UTILITIES',
        channelScope: 'SHARED',
        documentRef: `HD-DIEN-${f2m1}`,
        description: 'Tiền điện làm tròn lẻ 1 xu kiểm chứng residual POS',
        amount: '100.01',
        schedule: [{ serviceDate: `${f2m1}-12`, amount: '100.01' }],
      });
      assert.equal(oddExpenseRes.status, 201);
      const oddExpense = await oddExpenseRes.json();

      // Equal weights (280 ONLINE / 280 POS): half-up gives ONLINE = 50.01, POS exact residual = 50.00!
      assert.equal(oddExpense.allocations[0].onlineAmount, '50.01');
      assert.equal(oddExpense.allocations[0].posAmount, '50.00');

      // Concurrent confirm + closePeriod on f2m1 must serialize cleanly via expense_period_closures FOR UPDATE!
      const [concConfirm, concClose] = await Promise.all([
        postAs(acct, '/expenses', {
          sourceType: 'ACCOUNTING_VOUCHER',
          expenseCategory: 'SOFTWARE',
          channelScope: 'ONLINE',
          documentRef: `HD-PM-${f2m1}`,
          description: 'Chi phí phần mềm đồng thời lúc chốt kỳ',
          amount: '25.00',
          schedule: [{ serviceDate: `${f2m1}-15`, amount: '25.00' }],
        }),
        postAs(acct, `/expenses/periods/${f2m1}/close`, { expectedVersion: 1 }),
      ]);
      // Close or confirm ran first: either confirm won (201) and close failed version mismatch (409),
      // OR close won (201) and confirm rejected against CLOSED month (409)! Never both silently corrupt!
      const statuses = [concConfirm.status, concClose.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [201, 409]);

      // Fetch current period version of f2m1 and close if still OPEN; concurrent double-close -> only one wins!
      const periodsBeforeClose = await (
        await c.request(`/expenses/periods?from=${f2.from}&to=${f2.to}`, undefined, { actor: 'accountant' })
      ).json();
      const targetPeriod = periodsBeforeClose.periods.find((p) => p.periodMonth === f2m1);
      if (targetPeriod.status === 'OPEN') {
        const [c1, c2] = await Promise.all([
          postAs(acct, `/expenses/periods/${f2m1}/close`, { expectedVersion: targetPeriod.version }),
          postAs(acct, `/expenses/periods/${f2m1}/close`, { expectedVersion: targetPeriod.version }),
        ]);
        assert.deepEqual([c1.status, c2.status].sort((a, b) => a - b), [201, 409]);
      }

      // Direct new confirm into CLOSED f2m1 MUST be rejected 409!
      const blockedWrite = await postAs(acct, '/expenses', {
        sourceType: 'ACCOUNTING_VOUCHER',
        expenseCategory: 'MARKETING',
        channelScope: 'POS',
        documentRef: `HD-BLOCK-${f2m1}`,
        description: 'Ghi trực tiếp vào tháng đã khóa phải bị chặn',
        amount: '10.00',
        schedule: [{ serviceDate: `${f2m1}-20`, amount: '10.00' }],
      });
      assert.equal(blockedWrite.status, 409);

      // Adjustment targeting CLOSED f2m1 MUST be rejected 409!
      const closedAdj = await postAs(acct, `/expenses/${oddExpense.id}/adjustments`, {
        expectedVersion: oddExpense.version,
        documentRef: `DC-BLOCK-${f2m1}`,
        description: 'Điều chỉnh trực tiếp vào tháng đã khóa phải bị chặn',
        amount: '-10.00',
        schedule: [{ serviceDate: `${f2m1}-21`, amount: '-10.00' }],
      });
      assert.equal(closedAdj.status, 409);

      // Adjustment with stale expectedVersion MUST be rejected 409!
      const staleAdj = await postAs(acct, `/expenses/${oddExpense.id}/adjustments`, {
        expectedVersion: 999,
        documentRef: `DC-STALE-${f2m2}`,
        description: 'Điều chỉnh sai version phải bị chặn',
        amount: '-10.00',
        schedule: [{ serviceDate: `${f2m2}-02`, amount: '-10.00' }],
      });
      assert.equal(staleAdj.status, 409);

      // Valid adjustment posted to OPEN f2m2 succeeds & leaves CLOSED f2m1 untouched!
      const validAdjRes = await postAs(acct, `/expenses/${oddExpense.id}/adjustments`, {
        expectedVersion: oddExpense.version,
        channelScope: 'POS',
        documentRef: `DC-${f2m2}`,
        description: 'Điều chỉnh giảm chi phí điện ghi nhận vào kỳ mở kế tiếp',
        amount: '-20.00',
        schedule: [{ serviceDate: `${f2m2}-03`, amount: '-20.00' }],
      });
      assert.equal(validAdjRes.status, 201);
      const adjDetail = await validAdjRes.json();
      assert.equal(adjDetail.correctionOfId, oddExpense.id);
      assert.equal(adjDetail.amount, '-20.00');
      assert.equal(adjDetail.allocations[0].posAmount, '-20.00');

      const oddReload = await (
        await c.request(`/expenses/${oddExpense.id}`, undefined, { actor: 'accountant' })
      ).json();
      assert.equal(oddReload.version, oddExpense.version + 1);
      assert.equal(oddReload.allocations[0].allocationStatus, 'FROZEN');
      assert.equal(oddReload.allocations[0].onlineAmount, '50.01');
      assert.equal(oddReload.adjustments.length, 1);

      // Verify UC44 / UC59 / UC45 XLSX & PDF export on CLOSED month f2m1 show COMPLETE status & allocation sheet!
      const closedProfit = await (
        await c.request(`/reports/profit?from=${f2.from}&to=${f2.to}&channel=ALL`, undefined, {
          actor: 'owner',
        })
      ).json();
      const closedFin = await (
        await c.request(`/reports/finance?from=${f2.from}&to=${f2.to}&channel=ALL`, undefined, {
          actor: 'accountant',
        })
      ).json();
      assert.equal(closedProfit.operatingExpenses.status, 'COMPLETE');
      assert.equal(closedProfit.operatingExpenses.amount, closedFin.expenses.amount);
      assert.equal(closedProfit.operatingProfit.status, 'COMPLETE');
      assert.equal(closedProfit.operatingProfit.amount, closedFin.operatingProfit.amount);
      assert.equal(closedProfit.complete, true);

      const xlsxFin = await c.request(
        `/reports/export?format=xlsx&from=${f2.from}&to=${f2.to}&channel=ALL`,
        undefined,
        { actor: 'accountant' },
      );
      assert.equal(xlsxFin.status, 200);
      const bookFin = new Workbook();
      await bookFin.xlsx.load(Buffer.from(await xlsxFin.arrayBuffer()));
      assert.ok(bookFin.getWorksheet('Chi tiết phân bổ chi phí'));

      let addedOwnerExport = false;
      const client = await c.db.acquireClient();
      try {
        await client.query('BEGIN');
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('ecobike:rbac-graph', 0))");
        const ins = await client.query(
          `INSERT INTO role_permissions(role_id, permission_id)
           SELECT r.id, p.id FROM roles r, permissions p
           WHERE r.code = 'OWNER' AND p.code = 'UC45'
           ON CONFLICT DO NOTHING RETURNING role_id`,
        );
        addedOwnerExport = Boolean(ins.rowCount);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }

      try {
        const ownerWithExport = await loginCustom(c.base, 'demo_owner');
        const xlsxProfit = await fetch(
          `${c.base}/reports/profit/export?format=xlsx&from=${f2.from}&to=${f2.to}&channel=ALL`,
          { headers: { cookie: ownerWithExport.cookie } },
        );
        assert.equal(xlsxProfit.status, 200);
        const bookProfit = new Workbook();
        await bookProfit.xlsx.load(Buffer.from(await xlsxProfit.arrayBuffer()));
        assert.equal(
          bookProfit.getWorksheet('Tổng hợp lợi nhuận').getCell('B10').value,
          closedProfit.operatingExpenses.amount,
        );
        assert.equal(
          bookProfit.getWorksheet('Tổng hợp lợi nhuận').getCell('B11').value,
          closedProfit.operatingProfit.amount,
        );
        assert.ok(bookProfit.getWorksheet('Chi tiết phân bổ chi phí'));

        const pdfProfit = await fetch(
          `${c.base}/reports/profit/export?format=pdf&from=${f2.from}&to=${f2.to}&channel=ALL`,
          { headers: { cookie: ownerWithExport.cookie } },
        );
        assert.equal(pdfProfit.status, 200);
        assert.equal(Buffer.from(await pdfProfit.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
      } finally {
        if (addedOwnerExport) {
          const cleanupClient = await c.db.acquireClient();
          try {
            await cleanupClient.query('BEGIN');
            await cleanupClient.query("SELECT pg_advisory_xact_lock(hashtextextended('ecobike:rbac-graph', 0))");
            await cleanupClient.query(
              `DELETE FROM role_permissions
               WHERE role_id = (SELECT id FROM roles WHERE code = 'OWNER')
                 AND permission_id = (SELECT id FROM permissions WHERE code = 'UC45')`,
            );
            await cleanupClient.query('COMMIT');
          } catch (err) {
            await cleanupClient.query('ROLLBACK');
            throw err;
          } finally {
            cleanupClient.release();
          }
        }
      }
    });

    await t.test('closing an empty-weight month makes ALL complete while single-channel filter reports PROVISIONAL_UNALLOCATED', async () => {
      // f3m2 has zero sales; post a SHARED expense in f3m2 and close f3m2 cleanly.
      const unallocRes = await postAs(acct, '/expenses', {
        sourceType: 'ACCOUNTING_VOUCHER',
        expenseCategory: 'OTHER',
        channelScope: 'SHARED',
        documentRef: `HD-UNALLOC-${f3m2}`,
        description: 'Chi phí chung trong tháng không phát sinh doanh số',
        amount: '150.00',
        schedule: [{ serviceDate: `${f3m2}-05`, amount: '150.00' }],
      });
      assert.equal(unallocRes.status, 201);

      const f3m2End = `${addMonths(f3m2, 1)}-01`;
      const f3Periods = await (
        await c.request(`/expenses/periods?from=${f3m2}-01&to=${f3m2End}`, undefined, {
          actor: 'accountant',
        })
      ).json();
      const targetUnalloc = f3Periods.periods.find((p) => p.periodMonth === f3m2);
      const closeUnalloc = await postAs(acct, `/expenses/periods/${f3m2}/close`, {
        expectedVersion: targetUnalloc.version,
      });
      assert.equal(closeUnalloc.status, 201);

      const storeScope = await (
        await c.request(`/reports/profit?from=${f3m2}-01&to=${f3m2End}&channel=ALL`, undefined, {
          actor: 'owner',
        })
      ).json();
      assert.equal(storeScope.operatingExpenses.status, 'COMPLETE');
      assert.equal(storeScope.operatingExpenses.amount, '150.00');
      assert.equal(storeScope.operatingExpenses.unallocatedAmount, '150.00');

      const channelScope = await (
        await c.request(`/reports/profit?from=${f3m2}-01&to=${f3m2End}&channel=ONLINE`, undefined, {
          actor: 'owner',
        })
      ).json();
      assert.equal(channelScope.operatingExpenses.status, 'PROVISIONAL_UNALLOCATED');
      assert.equal(channelScope.operatingExpenses.amount, '0.00');
      assert.equal(channelScope.operatingExpenses.unallocatedAmount, '150.00');
      assert.equal(channelScope.operatingProfit.status, 'PROVISIONAL');
      assert.equal(channelScope.complete, false);
    });
  } finally {
    await c.app.close();
  }
});
