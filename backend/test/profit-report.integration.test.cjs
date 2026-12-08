const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Workbook } = require('exceljs');
const { setup: baseEmployeeSetup } = require('./helpers/employee-fixture.cjs');
const { revenueFixture } = require('./helpers/revenue-fixture.cjs');
const { ProfitReportService } = require('../dist/modules/reporting/profit-report.service');
const { RevenueReportService } = require('../dist/modules/reporting/revenue-report.service');

test('UC59 Owner profit report and UC45 profit export match UC44/UC52/UC54 on one snapshot and handle incomplete/return-only edge cases', async (t) => {
  const c = await baseEmployeeSetup();
  let addedOwnerExport = false;

  const lockRbacWrite = async (work) => {
    const client = await c.db.acquireClient();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('ecobike:rbac-graph', 0))",
      );
      const res = await work(client);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  };

  try {
    const f = await revenueFixture(c.db, c.actors.owner.user.id, { returnCost: '61.50' });
    const period = `from=${f.from}&to=${f.to}`;

    // Synthetic custom non-OWNER role WITH UC59 & UC45 still cannot read or export Owner profit.
    const customRoleId = await lockRbacWrite(async (client) => {
      const roleId = (
        await client.query(
          'INSERT INTO roles(code, name) VALUES ($1, $1) RETURNING id::text AS id',
          [`PROF_DELEGATE_${randomUUID().replaceAll('-', '').slice(0, 12)}`],
        )
      ).rows[0].id;
      await client.query(
        "INSERT INTO role_permissions(role_id, permission_id) SELECT $1, id FROM permissions WHERE code IN ('UC59', 'UC45')",
        [roleId],
      );
      return roleId;
    });

    const delegatedEmp = await c.create();
    await c.db.query('UPDATE users SET role_id = $2 WHERE id = $1', [
      delegatedEmp.user.id,
      customRoleId,
    ]);
    const delegatedActor = await c.login(delegatedEmp.user);

    const inactiveOwnerEmp = await c.create('OWNER');
    await c.db.query("UPDATE employees SET status = 'INACTIVE' WHERE id = $1", [
      inactiveOwnerEmp.employee.id,
    ]);
    const inactiveOwnerActor = await c.login(inactiveOwnerEmp.user);

    await t.test('access control refuses anonymous 401, non-OWNER, delegated UC59+UC45, inactive OWNER, and Owner without UC45 on export', async () => {
      assert.equal((await fetch(`${c.base}/reports/profit?${period}`)).status, 401);
      assert.equal((await fetch(`${c.base}/reports/profit/export?format=xlsx`)).status, 401);

      for (const actorName of ['manager', 'accountant', 'warehouse', 'user']) {
        assert.equal(
          (await c.request(`/reports/profit?${period}`, undefined, { actor: c.actors[actorName] }))
            .status,
          403,
        );
        assert.equal(
          (
            await c.request(`/reports/profit/export?format=xlsx&${period}`, undefined, {
              actor: c.actors[actorName],
            })
          ).status,
          403,
        );
      }

      assert.equal(
        (await c.request(`/reports/profit?${period}`, undefined, { actor: delegatedActor }))
          .status,
        403,
      );
      assert.equal(
        (
          await c.request(`/reports/profit/export?format=xlsx&${period}`, undefined, {
            actor: delegatedActor,
          })
        ).status,
        403,
      );
      assert.equal(
        (await c.request(`/reports/profit?${period}`, undefined, { actor: inactiveOwnerActor }))
          .status,
        403,
      );

      // Owner without UC45 can read UC59 but is refused 403 on export until UC45 is granted.
      assert.equal(
        (await c.request(`/reports/profit?${period}`, undefined, { actor: c.actors.owner }))
          .status,
        200,
      );
      assert.equal(
        (
          await c.request(`/reports/profit/export?format=xlsx&${period}`, undefined, {
            actor: c.actors.owner,
          })
        ).status,
        403,
      );
    });

    await t.test('UC59 matches UC44 revenue/COGS and UC52/UC54 on the same period, leaves expense/operating null, and computes margin', async () => {
      const beforeReads = await f.before();
      const [profitRes, financeRes, revenueRes, dashRes] = await Promise.all([
        c.request(`/reports/profit?${period}&channel=ALL`, undefined, {
          actor: c.actors.owner,
        }),
        c.request(`/reports/finance?${period}&channel=ALL`, undefined, {
          actor: c.actors.accountant,
        }),
        c.request(`/reports/revenue?${period}&channel=ALL`, undefined, {
          actor: c.actors.manager,
        }),
        c.request(`/dashboard?${period}&channel=ALL`, undefined, {
          actor: c.actors.owner,
        }),
      ]);

      assert.equal(profitRes.status, 200);
      assert.match(profitRes.headers.get('cache-control') ?? '', /no-store/);
      const profit = await profitRes.json();
      const finance = await financeRes.json();
      const revenue = await revenueRes.json();
      const dash = await dashRes.json();

      // Exact cross-report consistency: UC59 = UC44 = UC52 = UC54 net revenue and COGS.
      assert.equal(profit.totals.netRevenue, '260.00');
      assert.equal(profit.totals.netRevenue, dash.kpis.revenue.total.net);
      assert.deepEqual(
        profit.channels.map((ch) => ({
          channel: ch.channel,
          net: ch.netRevenue,
        })),
        revenue.summary.map((ch) => ({ channel: ch.channel, net: ch.net })),
      );
      assert.deepEqual(
        profit.channels.map((ch) => ({
          channel: ch.channel,
          sold: ch.soldCogs,
          reversed: ch.reversedCogs,
          net: ch.netCogs,
        })),
        finance.costs.map((ch) => ({
          channel: ch.channel,
          sold: ch.sold,
          reversed: ch.reversed,
          net: ch.net,
        })),
      );

      // Gross profit = 260.00 - (123.00 + 123.00 - 61.50 = 184.50) = 75.50.
      // Margin = 75.50 / 260.00 * 100 = 29.04%.
      assert.equal(profit.grossComplete, true);
      assert.equal(profit.grossProfit.status, 'COMPLETE');
      assert.equal(profit.grossProfit.amount, '75.50');
      assert.equal(profit.grossMargin.status, 'OK');
      assert.equal(profit.grossMargin.percentage, '29.04');

      // Confirmed expenses unavailable => operating expense/profit/margin remain null, never 0.
      const hasExpenseStorage = Boolean(
        (await c.db.query("SELECT to_regclass('public.operating_expenses') AS t")).rows[0]?.t,
      );
      assert.equal(profit.operatingExpenses.storageReady, hasExpenseStorage);
      assert.equal(
        profit.operatingExpenses.status,
        hasExpenseStorage ? 'OPEN_PERIOD_UNCLOSED' : 'STORAGE_REVIEW_REQUIRED',
      );
      assert.equal(profit.operatingExpenses.amount, null);
      assert.equal(profit.operatingProfit.status, 'INCOMPLETE_EXPENSES');
      assert.equal(profit.operatingProfit.amount, null);
      assert.equal(profit.operatingMargin.percentage, null);
      assert.equal(profit.complete, false);

      // Cash does not leak into profit calculation.
      assert.equal(Object.hasOwn(profit, 'cash'), false);

      assert.deepEqual(await f.before(), beforeReads);
    });

    await t.test('cross-period return with non-positive revenue marks grossMargin NOT_APPLICABLE; missing COGS makes grossProfit INCOMPLETE (null)', async () => {
      // Return-only period: net revenue = -20.00, net COGS = -61.50 => grossProfit = +41.50, margin N/A.
      const returnPeriod = `from=${f.instant(5).slice(0, 10)}&to=${f.instant(6).slice(0, 10)}&channel=ONLINE`;
      const retRes = await c.request(`/reports/profit?${returnPeriod}`, undefined, {
        actor: c.actors.owner,
      });
      assert.equal(retRes.status, 200);
      const retBody = await retRes.json();
      assert.equal(retBody.totals.netRevenue, '-20.00');
      assert.equal(retBody.totals.netCogs, '-61.50');
      assert.equal(retBody.grossComplete, true);
      assert.equal(retBody.grossProfit.status, 'COMPLETE');
      assert.equal(retBody.grossProfit.amount, '41.50');
      assert.equal(retBody.grossMargin.status, 'NOT_APPLICABLE');
      assert.equal(retBody.grossMargin.percentage, null);

      // Insert order with missing cogs_amount = NULL => grossProfit MUST become INCOMPLETE (amount: null).
      const missingOrder = await f.order('ONLINE', f.instant(9));
      await c.db.query('UPDATE order_items SET cogs_amount = NULL WHERE order_id = $1', [
        missingOrder.id,
      ]);

      const incompleteRes = await c.request(`/reports/profit?${period}&channel=ONLINE`, undefined, {
        actor: c.actors.owner,
      });
      assert.equal(incompleteRes.status, 200);
      const incomplete = await incompleteRes.json();
      assert.equal(incomplete.grossComplete, false);
      assert.equal(incomplete.grossProfit.status, 'INCOMPLETE');
      assert.equal(incomplete.grossProfit.amount, null);
      assert.equal(incomplete.grossMargin.status, 'INCOMPLETE');
      assert.equal(incomplete.grossMargin.percentage, null);
      assert.ok(incomplete.totals.costIssues >= 1);
    });

    await t.test('single REPEATABLE READ READ ONLY snapshot hides concurrent sale between revenue and COGS queries', async () => {
      let inserted;
      let runs = 0;
      const cookieToken = c.actors.owner.cookie.split('=')[1];
      const service = new ProfitReportService(
        {
          run: async (work) => {
            runs += 1;
            const reader = await c.db.acquireClient();
            try {
              await reader.query('BEGIN');
              const proxy = {
                query: async (sql, params) => {
                  const res = await reader.query(sql, params);
                  if (sql.includes('AS "mismatchedSales"') && !inserted) {
                    const writer = await c.db.acquireClient();
                    try {
                      await writer.query('BEGIN');
                      inserted = await f.order(
                        'POS',
                        f.instant(15),
                        '100.00',
                        f.instant(2),
                        '0',
                        writer,
                      );
                      await writer.query('COMMIT');
                    } catch (err) {
                      await writer.query('ROLLBACK');
                      throw err;
                    } finally {
                      writer.release();
                    }
                  }
                  return res;
                },
              };
              const out = await work(proxy);
              await reader.query('COMMIT');
              return out;
            } catch (err) {
              await reader.query('ROLLBACK');
              throw err;
            } finally {
              reader.release();
            }
          },
        },
        { requirePermissionOnClient: async () => {} },
        new RevenueReportService({
          acquireClient: () => {
            throw new Error('Nested transaction forbidden');
          },
        }),
      );

      const beforePos = await (
        await c.request(`/reports/profit?${period}&channel=POS`, undefined, {
          actor: c.actors.owner,
        })
      ).json();
      const snap = await service.read(c.actors.owner.user.id, cookieToken, {
        from: f.from,
        to: f.to,
        channel: 'POS',
        page: 1,
        costPage: 1,
      });
      assert.equal(runs, 1);
      assert.ok(inserted);
      assert.equal(snap.totals.netRevenue, beforePos.totals.netRevenue);
      assert.equal(snap.totals.netCogs, beforePos.totals.netCogs);
    });

    await t.test('UC45 profit export returns actual XLSX/PDF matching UI/API across pages when Owner holds UC59 + UC45', async () => {
      for (let i = 0; i < 21; i += 1) {
        await f.order('POS', f.instant(17), '100.00', f.instant(2), '0');
      }

      addedOwnerExport = await lockRbacWrite(async (client) => {
        const ownerRole = (await client.query("SELECT id FROM roles WHERE code = 'OWNER'")).rows[0].id;
        const uc45 = (await client.query("SELECT id FROM permissions WHERE code = 'UC45'")).rows[0].id;
        const ins = await client.query(
          'INSERT INTO role_permissions(role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING role_id',
          [ownerRole, uc45],
        );
        return Boolean(ins.rowCount);
      });

      const ownerWithExport = await c.login({ username: 'demo_owner' });
      const posSource = await (
        await c.request(`/reports/profit?${period}&channel=POS`, undefined, {
          actor: ownerWithExport,
        })
      ).json();

      const xlsxRes = await c.request(
        `/reports/profit/export?format=xlsx&${period}&channel=POS`,
        undefined,
        { actor: ownerWithExport },
      );
      assert.equal(xlsxRes.status, 200);
      assert.match(xlsxRes.headers.get('content-type') ?? '', /spreadsheetml/);
      assert.match(
        xlsxRes.headers.get('content-disposition') ?? '',
        /attachment; filename="ecobike-profit-/,
      );
      assert.match(xlsxRes.headers.get('cache-control') ?? '', /no-store/);
      assert.equal(xlsxRes.headers.get('x-content-type-options'), 'nosniff');

      const book = new Workbook();
      await book.xlsx.load(Buffer.from(await xlsxRes.arrayBuffer()));
      const summary = book.getWorksheet('Tổng hợp lợi nhuận');
      const channelSheet = book.getWorksheet('Lợi nhuận theo kênh');
      const revEntriesSheet = book.getWorksheet('Sự kiện doanh thu');
      const costEntriesSheet = book.getWorksheet('Sự kiện giá vốn');
      assert.equal(summary.getCell('B4').value, posSource.totals.netRevenue);
      assert.equal(summary.getCell('B7').value, posSource.totals.netCogs);
      assert.equal(summary.getCell('B8').value, posSource.grossProfit.amount);
      assert.match(String(summary.getCell('B10').value), /^Chưa khả dụng/);
      assert.equal(summary.getCell('B11').value, 'Chưa khả dụng');
      assert.equal(channelSheet.getCell('B2').value, posSource.channels[0].netRevenue);
      assert.ok(costEntriesSheet.rowCount - 1 === posSource.costTotal);
      assert.ok(costEntriesSheet.rowCount > 21);
      assert.ok(revEntriesSheet.rowCount > 21);

      const pdfRes = await c.request(
        `/reports/profit/export?format=pdf&${period}&channel=POS`,
        undefined,
        { actor: ownerWithExport },
      );
      assert.equal(pdfRes.status, 200);
      assert.match(pdfRes.headers.get('content-type') ?? '', /application\/pdf/);
      const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
      assert.equal(pdfBuf.subarray(0, 5).toString(), '%PDF-');
      assert.match(pdfBuf.toString('latin1'), /FontFile2/);

      // Reject bad query formats & accountant even after UC45 check.
      assert.equal(
        (
          await c.request(`/reports/profit/export?format=csv&${period}`, undefined, {
            actor: ownerWithExport,
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await c.request(`/reports/profit/export?format=xlsx&${period}&costPage=2`, undefined, {
            actor: ownerWithExport,
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await c.request(`/reports/profit/export?format=xlsx&${period}`, undefined, {
            actor: c.actors.accountant,
          })
        ).status,
        403,
      );
    });
  } finally {
    if (addedOwnerExport) {
      await lockRbacWrite(async (client) => {
        await client.query(
          "DELETE FROM role_permissions WHERE role_id = (SELECT id FROM roles WHERE code = 'OWNER') AND permission_id = (SELECT id FROM permissions WHERE code = 'UC45')",
        );
      });
    }
    await c.app.close();
  }
});
