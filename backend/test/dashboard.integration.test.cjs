const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setup: baseEmployeeSetup } = require('./helpers/employee-fixture.cjs');
const { revenueFixture } = require('./helpers/revenue-fixture.cjs');
const { DashboardService } = require('../dist/modules/dashboard/dashboard.service');
const { RevenueReportService } = require('../dist/modules/reporting/revenue-report.service');

test('UC54 Owner dashboard enforces concrete OWNER + UC54, shares one RR snapshot, isolates KPI failures, and reads zero mutations', async (t) => {
  const c = await baseEmployeeSetup();
  try {
    const f = await revenueFixture(c.db, c.actors.owner.user.id, { returnCost: '61.50' });
    const period = `from=${f.from}&to=${f.to}`;

    // Isolated synthetic non-OWNER role WITH UC54 granted still cannot view Owner dashboard.
    const client = await c.db.acquireClient();
    let customRoleId;
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('ecobike:rbac-graph', 0))");
      customRoleId = (
        await client.query(
          "INSERT INTO roles(code, name) VALUES ($1, $1) RETURNING id::text AS id",
          [`DASH_DELEGATE_${randomUUID().replaceAll('-', '').slice(0, 12)}`],
        )
      ).rows[0].id;
      await client.query(
        "INSERT INTO role_permissions(role_id, permission_id) SELECT $1, id FROM permissions WHERE code = 'UC54'",
        [customRoleId],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const delegatedEmp = await c.create();
    await c.db.query('UPDATE users SET role_id = $2 WHERE id = $1', [
      delegatedEmp.user.id,
      customRoleId,
    ]);
    const delegatedActor = await c.login(delegatedEmp.user);

    // Isolated OWNER account whose must_change_password is true or employee is inactive must be blocked.
    const blockedOwnerEmp = await c.create('OWNER');
    await c.db.query(
      "UPDATE employees SET status = 'INACTIVE' WHERE id = $1",
      [blockedOwnerEmp.employee.id],
    );
    const blockedOwnerActor = await c.login(blockedOwnerEmp.user);

    await t.test('anonymous 401 and non-OWNER / delegated UC54 / inactive-employee OWNER 403', async () => {
      assert.equal((await fetch(`${c.base}/dashboard`)).status, 401);
      for (const actorName of ['manager', 'accountant', 'warehouse', 'user']) {
        const res = await c.request(`/dashboard?${period}`, undefined, {
          actor: c.actors[actorName],
        });
        assert.equal(res.status, 403);
      }

      const delegatedRes = await c.request(`/dashboard?${period}`, undefined, {
        actor: delegatedActor,
      });
      assert.equal(delegatedRes.status, 403);

      const blockedRes = await c.request(`/dashboard?${period}`, undefined, {
        actor: blockedOwnerActor,
      });
      assert.equal(blockedRes.status, 403);
    });

    await t.test('Owner sees period-filtered revenue/cash consistent with UC52/UC44 and current store inventory/approvals without COGS leak', async () => {
      const beforeReads = await f.before();
      const res = await c.request(`/dashboard?${period}&channel=ALL`, undefined, {
        actor: c.actors.owner,
      });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('cache-control') ?? '', /no-store/);
      const body = await res.json();
      const rawText = JSON.stringify(body);
      assert.equal(rawText.includes('average_unit_cost'), false);
      assert.equal(rawText.includes('cogs'), false);

      assert.equal(body.timezone, 'Asia/Ho_Chi_Minh');
      assert.equal(body.kpis.revenue.status, 'OK');
      assert.equal(body.kpis.revenue.total.sales, '280.00');
      assert.equal(body.kpis.revenue.total.returns, '20.00');
      assert.equal(body.kpis.revenue.total.net, '260.00');
      assert.equal(body.kpis.revenue.total.delivered, 2);

      assert.equal(body.kpis.cash.status, 'OK');
      assert.equal(body.kpis.cash.scope, 'ORDER_PAYMENTS_AND_REFUNDS');
      assert.equal(body.kpis.cash.total.collected, '106.00');
      assert.equal(body.kpis.cash.total.refunded, '22.00');
      assert.equal(body.kpis.cash.total.net, '84.00');

      // Cross-check against UC52 RevenueReportService for the exact same window.
      const revRes = await c.request(`/reports/revenue?${period}&channel=ALL`, undefined, {
        actor: c.actors.manager,
      });
      assert.equal(revRes.status, 200);
      const rev = await revRes.json();
      assert.deepEqual(
        body.kpis.revenue.channels.map((ch) => ({
          channel: ch.channel,
          sales: ch.sales,
          returns: ch.returns,
          net: ch.net,
        })),
        rev.summary.map((ch) => ({
          channel: ch.channel,
          sales: ch.sales,
          returns: ch.returns,
          net: ch.net,
        })),
      );

      // Historical filter preserves store-wide current inventory and pending approvals identically.
      assert.equal(body.kpis.inventory.periodFiltered, false);
      assert.equal(body.kpis.inventory.channelFiltered, false);
      assert.equal(body.kpis.approvals.periodFiltered, false);
      assert.equal(body.kpis.approvals.channelFiltered, false);

      const pastRes = await c.request(
        '/dashboard?from=2000-01-01&to=2000-02-01&channel=POS',
        undefined,
        { actor: c.actors.owner },
      );
      assert.equal(pastRes.status, 200);
      const past = await pastRes.json();
      assert.equal(past.kpis.revenue.total.net, '0.00');
      assert.deepEqual(past.kpis.inventory.total, body.kpis.inventory.total);
      assert.deepEqual(past.kpis.inventory.kinds, body.kpis.inventory.kinds);
      assert.deepEqual(past.kpis.approvals.total, body.kpis.approvals.total);
      assert.deepEqual(past.kpis.approvals.types, body.kpis.approvals.types);

      assert.deepEqual(await f.before(), beforeReads);
    });

    await t.test('one REPEATABLE READ READ ONLY snapshot hides concurrent committed sale; SAVEPOINT isolates failing KPI from others', async () => {
      const cookieToken = c.actors.owner.cookie.split('=')[1];
      const sessions = {
        requirePermissionOnClient: async () => {},
      };

      // Case A: concurrent committed order during dashboard read must not appear in revenue or inventory mismatch.
      let committedOrder;
      let acquired = 0;
      const snapshotService = new DashboardService(
        {
          run: async (work) => {
            acquired += 1;
            const reader = await c.db.acquireClient();
            try {
              await reader.query('BEGIN');
              const proxy = {
                query: async (sql, params) => {
                  const res = await reader.query(sql, params);
                  if (sql.includes('AS "mismatchedSales"') && !committedOrder) {
                    const writer = await c.db.acquireClient();
                    try {
                      await writer.query('BEGIN');
                      committedOrder = await f.order('POS', f.instant(12), '150.00', f.instant(2), '0', writer);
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
              const result = await work(proxy);
              await reader.query('COMMIT');
              return result;
            } catch (err) {
              await reader.query('ROLLBACK');
              throw err;
            } finally {
              reader.release();
            }
          },
        },
        sessions,
        new RevenueReportService({ acquireClient: () => { throw new Error('Nested poolForbidden'); } }),
      );

      const baseline = await (
        await c.request(`/dashboard?${period}&channel=POS`, undefined, { actor: c.actors.owner })
      ).json();
      const snap = await snapshotService.read(c.actors.owner.user.id, cookieToken, {
        from: f.from,
        to: f.to,
        channel: 'POS',
        kpis: ['revenue', 'cash', 'inventory', 'approvals'],
      });
      assert.equal(acquired, 1);
      assert.ok(committedOrder);
      assert.equal(snap.kpis.revenue.total.net, baseline.kpis.revenue.total.net);

      // Verify after-commit read now reflects the committed POS order (+140.00 net = 150.00 - 10.00 discount).
      const after = await (
        await c.request(`/dashboard?${period}&channel=POS`, undefined, { actor: c.actors.owner })
      ).json();
      assert.equal(
        Number(after.kpis.revenue.total.net) - Number(baseline.kpis.revenue.total.net),
        140,
      );

      // Case B: SAVEPOINT isolates a failing KPI (inventory SQL failure) without crashing revenue/cash/approvals.
      const failingService = new DashboardService(
        {
          run: async (work) => {
            const reader = await c.db.acquireClient();
            try {
              await reader.query('BEGIN');
              const proxy = {
                query: async (sql, params) => {
                  if (sql.includes('FROM products p') && sql.includes('JOIN inventories i')) {
                    return reader.query('SELECT * FROM nonexistent_uc54_probe_table');
                  }
                  return reader.query(sql, params);
                },
              };
              const result = await work(proxy);
              await reader.query('COMMIT');
              return result;
            } catch (err) {
              await reader.query('ROLLBACK');
              throw err;
            } finally {
              reader.release();
            }
          },
        },
        sessions,
        new RevenueReportService({ acquireClient: () => { throw new Error('Nested poolForbidden'); } }),
      );

      const degraded = await failingService.read(c.actors.owner.user.id, cookieToken, {
        from: f.from,
        to: f.to,
        channel: 'ALL',
        kpis: ['revenue', 'cash', 'inventory', 'approvals'],
      });
      assert.equal(degraded.kpis.revenue.status, 'OK');
      assert.equal(degraded.kpis.cash.status, 'OK');
      assert.equal(degraded.kpis.approvals.status, 'OK');
      assert.equal(degraded.kpis.inventory.status, 'ERROR');
      assert.equal(typeof degraded.kpis.inventory.message, 'string');
      assert.equal('total' in degraded.kpis.inventory, false);

      // Independent per-KPI retry (?kpis=inventory) succeeds cleanly on real HTTP route.
      const retryRes = await c.request(
        `/dashboard?${period}&channel=ALL&kpis=inventory`,
        undefined,
        { actor: c.actors.owner },
      );
      assert.equal(retryRes.status, 200);
      const retryBody = await retryRes.json();
      assert.deepEqual(retryBody.requested, ['inventory']);
      assert.equal(retryBody.kpis.inventory.status, 'OK');
      assert.equal(retryBody.kpis.revenue, undefined);
    });
  } finally {
    await c.app.close();
  }
});
