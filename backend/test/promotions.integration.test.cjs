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
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name, process.env.DB_NAME);
    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
    const actors = {};
    for (const name of ['manager', 'sales', 'warehouse', 'accountant', 'user']) {
      const r = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier: `demo_${name}`, password: 'Demo@1234' }),
      });
      assert.equal(r.status, 200);
      const cookie = r.headers.get('set-cookie').split(';')[0];
      actors[name] = { cookie, ...(await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json()) };
    }
    const request = (path, body, options = {}) => {
      const a = actors[options.actor ?? 'manager'];
      return fetch(`${base}${path}`, {
        method: options.method ?? (body === undefined ? 'GET' : 'POST'),
        headers: {
          cookie: a.cookie,
          'content-type': 'application/json',
          'idempotency-key': options.key ?? randomUUID(),
          'x-csrf-token': options.csrf ?? a.csrfToken,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    };
    const activeProduct = (
      await db.query("SELECT id::text AS id, sku FROM v_public_catalog ORDER BY id ASC LIMIT 1")
    ).rows[0];
    assert.ok(activeProduct, 'Expected at least one active public product in test DB');
    const fields = (overrides = {}) => ({
      code: `PR48_${randomUUID().slice(0, 8).toUpperCase()}`,
      discountType: 'PERCENTAGE',
      discountValue: '15.00',
      startDate: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      minOrder: '500000.00',
      maxDiscount: '1000000.00',
      channelScope: 'ALL',
      maxUses: 25,
      stackable: false,
      scopeType: 'SKU',
      isPublic: true,
      productIds: [activeProduct.id],
      ...overrides,
    });
    return { app, db, base, actors, request, activeProduct, fields };
  } catch (error) {
    await app.close();
    throw error;
  }
}

test('UC48 creates DRAFT, activates, publishes preview, updates and disables while preserving finalized order snapshots', async () => {
  const c = await setup();
  try {
    const body = c.fields();
    const key = randomUUID();
    const created = await c.request('/promotions', body, { key });
    assert.equal(created.status, 201);
    const draft = await created.json();
    assert.equal(draft.status, 'DRAFT');
    assert.equal(draft.version, 1);
    assert.equal(draft.stackable, false);
    assert.deepEqual(draft.productIds, [c.activeProduct.id]);
    assert.match(draft.revision, /^[a-f0-9]{64}$/);

    // Same key + same payload replays cleanly; different payload conflicts
    const replay = await c.request('/promotions', body, { key });
    assert.equal(replay.status, 201);
    assert.deepEqual(await replay.json(), draft);
    assert.equal((await c.request('/promotions', { ...body, discountValue: '20.00' }, { key })).status, 409);

    // Draft is NOT shown in public UC04 product preview yet
    const beforeActivatePreview = await (await fetch(`${c.base}/products/${encodeURIComponent(c.activeProduct.sku)}`)).json();
    assert.ok(!beforeActivatePreview.data.promotionPreview.some((p) => p.code === draft.code));

    // Activate
    const actRes = await c.request(`/promotions/${draft.id}/activate`, {
      expectedRevision: draft.revision,
      reason: 'Manager approves seasonal SKU campaign',
    });
    assert.equal(actRes.status, 201);
    const active = await actRes.json();
    assert.equal(active.status, 'ACTIVE');
    assert.equal(active.version, 2);
    assert.notEqual(active.revision, draft.revision);

    // Stale activation fails
    assert.equal(
      (
        await c.request(`/promotions/${draft.id}/activate`, {
          expectedRevision: draft.revision,
          reason: 'Stale retry activation',
        })
      ).status,
      409,
    );

    // Active public promotion appears in UC04 preview
    const activePreview = await (await fetch(`${c.base}/products/${encodeURIComponent(c.activeProduct.sku)}`)).json();
    assert.ok(activePreview.data.promotionPreview.some((p) => p.code === active.code && Number(p.discountValue) === 15));

    // Attach a finalized order snapshot referencing this promotion
    const order = (
      await c.db.query(
        `INSERT INTO orders(code, customer_id, channel, status, payment_status, promotion_id, receiver_name, subtotal, discount_amount, total_amount, placed_at, checkout_key, fulfillment_method)
         VALUES ($1, 1, 'ONLINE', 'COMPLETED', 'PAID', $2, 'Snapshot Customer', 10000000.00, 1000000.00, 9000000.00, now(), $3, 'DELIVERY')
         RETURNING id::text AS id, promotion_id::text AS "promotionId", discount_amount::text AS "discountAmount", total_amount::text AS "totalAmount"`,
        [`ORD-${randomUUID().slice(0, 8)}`, active.id, randomUUID()],
      )
    ).rows[0];

    // Editing promotion fails if maxUses < usedCount (1)
    assert.equal(
      (
        await c.request(
          `/promotions/${active.id}`,
          { ...body, maxUses: 1, discountValue: '5.00', expectedRevision: active.revision, reason: 'Try valid maxUses' },
          { method: 'PATCH' },
        )
      ).status,
      200,
    );
    const secondOrder = (
      await c.db.query(
        `INSERT INTO orders(code, customer_id, channel, status, payment_status, promotion_id, receiver_name, subtotal, discount_amount, total_amount, placed_at, checkout_key, fulfillment_method)
         VALUES ($1, 1, 'ONLINE', 'COMPLETED', 'PAID', $2, 'Snapshot Customer 2', 10000000.00, 500000.00, 9500000.00, now(), $3, 'DELIVERY')
         RETURNING id::text AS id`,
        [`ORD-${randomUUID().slice(0, 8)}`, active.id, randomUUID()],
      )
    ).rows[0];
    assert.ok(secondOrder.id);
    const afterUsed = await (await c.request(`/promotions/${active.id}`)).json();
    assert.equal(afterUsed.usedCount, 2);
    assert.equal(
      (
        await c.request(
          `/promotions/${active.id}`,
          { ...body, maxUses: 1, discountValue: '4.00', expectedRevision: afterUsed.revision, reason: 'Cannot reduce maxUses below usedCount' },
          { method: 'PATCH' },
        )
      ).status,
      409,
    );

    // Disable promotion -> removes from UC04 preview without modifying finalized order snapshot
    const disRes = await c.request(`/promotions/${active.id}/disable`, {
      expectedRevision: afterUsed.revision,
      reason: 'Manager ends promotion early',
    });
    assert.equal(disRes.status, 201);
    const disabled = await disRes.json();
    assert.equal(disabled.status, 'INACTIVE');

    const afterDisablePreview = await (await fetch(`${c.base}/products/${encodeURIComponent(c.activeProduct.sku)}`)).json();
    assert.ok(!afterDisablePreview.data.promotionPreview.some((p) => p.code === disabled.code));

    const orderAfter = (
      await c.db.query(
        'SELECT id::text AS id, promotion_id::text AS "promotionId", discount_amount::text AS "discountAmount", total_amount::text AS "totalAmount" FROM orders WHERE id=$1',
        [order.id],
      )
    ).rows[0];
    assert.deepEqual(orderAfter, order);

    const logs = (
      await c.db.query(
        "SELECT after_json FROM audit_logs WHERE action='PROMOTION_OPERATION' AND entity='promotions' AND entity_id=$1 ORDER BY id",
        [active.id],
      )
    ).rows;
    assert.equal(logs.length, 4);
    assert.ok(!JSON.stringify(disabled).includes('operationKey'));
  } finally {
    await c.app.close();
  }
});

test('UC48 rejects invalid percentages, dates, stackable=true, scope mismatches, expired activation and unauthorized actors', async () => {
  const c = await setup();
  try {
    assert.equal((await fetch(`${c.base}/promotions`)).status, 401);
    for (const actor of ['user', 'sales', 'warehouse', 'accountant']) {
      assert.equal((await c.request('/promotions', undefined, { actor })).status, 403);
      assert.equal((await c.request('/promotions', c.fields(), { actor })).status, 403);
    }
    assert.equal((await c.request('/promotions', c.fields(), { csrf: 'bad-csrf' })).status, 403);
    assert.equal((await c.request('/promotions', c.fields(), { key: 'not-uuid' })).status, 400);

    const invalidCases = [
      { discountType: 'PERCENTAGE', discountValue: '101.00' },
      { discountType: 'PERCENTAGE', discountValue: '0' },
      { startDate: new Date(Date.now() + 3600000).toISOString(), endDate: new Date(Date.now() - 3600000).toISOString() },
      { stackable: true },
      { scopeType: 'SKU', productIds: [] },
      { scopeType: 'ALL', productIds: [c.activeProduct.id] },
      { discountType: 'FIXED', discountValue: '500000.00', maxDiscount: '100000.00' },
      { maxUses: 0 },
      { channelScope: 'MOBILE' },
    ];
    for (const patch of invalidCases) {
      assert.equal((await c.request('/promotions', c.fields(patch))).status, 400);
    }

    // Expired promotion can be saved as DRAFT, but cannot be activated
    const expiredRes = await c.request(
      '/promotions',
      c.fields({
        scopeType: 'ALL',
        productIds: [],
        startDate: new Date(Date.now() - 7200000).toISOString(),
        endDate: new Date(Date.now() - 3600000).toISOString(),
      }),
    );
    assert.equal(expiredRes.status, 201);
    const expired = await expiredRes.json();
    assert.equal(
      (
        await c.request(`/promotions/${expired.id}/activate`, {
          expectedRevision: expired.revision,
          reason: 'Should fail because already expired',
        })
      ).status,
      400,
    );

    // Duplicate code conflicts (409)
    assert.equal((await c.request('/promotions', c.fields({ code: expired.code, scopeType: 'ALL', productIds: [] }))).status, 409);

    // Literal search (_ is not a wildcard; % matches nothing) and strict pagination validation
    const suffix = randomUUID().slice(0, 6).toUpperCase();
    const token = `LIT_${suffix}`;
    const decoy = `LITX${suffix}`;
    assert.equal((await c.request('/promotions', c.fields({ code: token, scopeType: 'ALL', productIds: [] }))).status, 201);
    assert.equal((await c.request('/promotions', c.fields({ code: decoy, scopeType: 'ALL', productIds: [] }))).status, 201);
    const list = await (await c.request(`/promotions?q=${encodeURIComponent(token)}`)).json();
    assert.equal(list.total, 1);
    assert.equal(list.promotions[0].code, token);
    assert.equal((await (await c.request('/promotions?q=%25')).json()).total, 0);
    for (const badPath of ['/promotions?page=0', '/promotions?status=HACK', '/promotions?extra=1', '/promotions/9223372036854775808']) {
      assert.equal((await c.request(badPath)).status, 400);
    }
  } finally {
    await c.app.close();
  }
});

test('UC48 audit failure rolls back promotion creation and transition cleanly for safe retry', async () => {
  const c = await setup();
  const acquire = c.db.acquireClient.bind(c.db);
  let failAudit = false;
  c.db.acquireClient = async () => {
    const client = await acquire();
    const query = client.query.bind(client);
    const release = client.release.bind(client);
    client.query = async (sql, ...args) => {
      if (failAudit && typeof sql === 'string' && sql.includes('INSERT INTO audit_logs') && sql.includes('PROMOTION_OPERATION')) {
        failAudit = false;
        throw new Error('Injected promotion audit failure');
      }
      return query(sql, ...args);
    };
    client.release = (...args) => {
      client.query = query;
      client.release = release;
      release(...args);
    };
    return client;
  };

  try {
    const body = c.fields({ scopeType: 'ALL', productIds: [] });
    const createKey = randomUUID();
    failAudit = true;
    assert.equal((await c.request('/promotions', body, { key: createKey })).status, 500);
    assert.equal((await c.db.query('SELECT count(*)::int AS n FROM promotions WHERE code = $1', [body.code])).rows[0].n, 0);

    const retryCreate = await c.request('/promotions', body, { key: createKey });
    assert.equal(retryCreate.status, 201);
    const draft = await retryCreate.json();

    const actKey = randomUUID();
    failAudit = true;
    assert.equal(
      (
        await c.request(
          `/promotions/${draft.id}/activate`,
          { expectedRevision: draft.revision, reason: 'Activate after rollback verification' },
          { key: actKey },
        )
      ).status,
      500,
    );
    assert.equal((await (await c.request(`/promotions/${draft.id}`)).json()).status, 'DRAFT');

    const retryAct = await c.request(
      `/promotions/${draft.id}/activate`,
      { expectedRevision: draft.revision, reason: 'Activate after rollback verification' },
      { key: actKey },
    );
    assert.equal(retryAct.status, 201);
    assert.equal((await retryAct.json()).status, 'ACTIVE');
  } finally {
    c.db.acquireClient = acquire;
    await c.app.close();
  }
});
