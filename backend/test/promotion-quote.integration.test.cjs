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
    const createProduct = async (price, stock = 5) => {
      const sku = `UC23_${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`;
      const p = (
        await db.query(
          `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
             list_price,cost_price_reference,warranty_months,battery_warranty_months,
             warranty_policy_version,status,description,color)
           SELECT $1,$2,product_kind,category_id,brand_id,vehicle_type_id,
             $3,cost_price_reference,warranty_months,battery_warranty_months,
             warranty_policy_version,'ACTIVE',description,color
           FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1
           RETURNING id::text AS id, sku, list_price::text AS list_price`,
          [sku, `UC23 Bike ${sku}`, price],
        )
      ).rows[0];
      await db.query(
        'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity) VALUES ($1,$2,0,0,1)',
        [p.id, stock],
      );
      return p;
    };
    const createActivePromo = async (overrides = {}) => {
      const m = actors.manager;
      const body = {
        code: `Q23_${randomUUID().slice(0, 8).toUpperCase()}`,
        discountType: 'PERCENTAGE',
        discountValue: '10.00',
        startDate: new Date(Date.now() - 3600 * 1000).toISOString(),
        endDate: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
        minOrder: '1000000.00',
        maxDiscount: '1500000.00',
        channelScope: 'ALL',
        maxUses: 10,
        stackable: false,
        scopeType: 'ALL',
        isPublic: true,
        productIds: [],
        ...overrides,
      };
      const cr = await fetch(`${base}/promotions`, {
        method: 'POST',
        headers: { cookie: m.cookie, 'content-type': 'application/json', 'x-csrf-token': m.csrfToken, 'idempotency-key': randomUUID() },
        body: JSON.stringify(body),
      });
      assert.equal(cr.status, 201);
      const draft = await cr.json();
      const act = await fetch(`${base}/promotions/${draft.id}/activate`, {
        method: 'POST',
        headers: { cookie: m.cookie, 'content-type': 'application/json', 'x-csrf-token': m.csrfToken, 'idempotency-key': randomUUID() },
        body: JSON.stringify({ expectedRevision: draft.revision, reason: 'Activate UC23 fixture promo' }),
      });
      assert.equal(act.status, 201);
      return act.json();
    };
    const openGuestCart = async (items) => {
      const opened = await fetch(`${base}/carts`);
      assert.equal(opened.status, 200);
      const cookie = (opened.headers.get('set-cookie') ?? '').split(';')[0];
      const csrf = (await opened.json()).csrfToken;
      for (const item of items) {
        const added = await fetch(`${base}/carts/items`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrf },
          body: JSON.stringify(item),
        });
        assert.equal(added.status, 201);
      }
      return { cookie, csrf };
    };
    return { app, db, base, actors, createProduct, createActivePromo, openGuestCart };
  } catch (error) {
    await app.close();
    throw error;
  }
}

test('UC23 quotes eligible SKU/channel promotions without consuming uses and rejects ineligible codes', async () => {
  const c = await setup();
  try {
    const eligibleProd = await c.createProduct('10000000.00');
    const otherProd = await c.createProduct('4000000.00');
    const skuPromo = await c.createActivePromo({
      scopeType: 'SKU',
      productIds: [eligibleProd.id],
      channelScope: 'POS',
      minOrder: '5000000.00',
      maxDiscount: '1200000.00',
      discountValue: '15.00',
    });

    // Unauthenticated rejected
    assert.equal(
      (
        await fetch(`${c.base}/promotions/quote`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: skuPromo.code, channel: 'POS', items: [{ sku: eligibleProd.sku, quantity: 1 }] }),
        })
      ).status,
      401,
    );

    // Warehouse & Accountant without UC23 or customer profile rejected
    for (const actor of ['warehouse', 'accountant']) {
      assert.equal(
        (
          await fetch(`${c.base}/promotions/quote`, {
            method: 'POST',
            headers: { cookie: c.actors[actor].cookie, 'content-type': 'application/json' },
            body: JSON.stringify({ code: skuPromo.code, channel: 'POS', items: [{ sku: eligibleProd.sku, quantity: 1 }] }),
          })
        ).status,
        403,
      );
    }

    // SALES_STAFF quotes mixed cart on POS: 15% of 10,000,000 = 1,500,000 capped to 1,200,000
    const staffQuote = await fetch(`${c.base}/promotions/quote`, {
      method: 'POST',
      headers: { cookie: c.actors.sales.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({
        code: skuPromo.code,
        channel: 'POS',
        items: [
          { sku: eligibleProd.sku, quantity: 1 },
          { sku: otherProd.sku, quantity: 1 },
        ],
      }),
    });
    assert.equal(staffQuote.status, 200);
    const q = await staffQuote.json();
    assert.equal(q.eligible, true);
    assert.equal(q.previewOnly, true);
    assert.equal(q.subtotal, '14000000.00');
    assert.equal(q.eligibleSubtotal, '10000000.00');
    assert.equal(q.discountAmount, '1200000.00');
    assert.equal(q.finalMerchandise, '12800000.00');
    assert.equal(q.usedCount, 0);

    // Confirm preview did NOT consume usage
    const afterUses = (
      await c.db.query("SELECT count(*)::int AS n FROM orders WHERE promotion_id = $1", [skuPromo.id])
    ).rows[0].n;
    assert.equal(afterUses, 0);

    // Channel mismatch (POS promo on ONLINE) -> 422
    assert.equal(
      (
        await fetch(`${c.base}/promotions/quote`, {
          method: 'POST',
          headers: { cookie: c.actors.sales.cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ code: skuPromo.code, channel: 'ONLINE', items: [{ sku: eligibleProd.sku, quantity: 1 }] }),
        })
      ).status,
      422,
    );

    // Wrong SKU -> 422
    assert.equal(
      (
        await fetch(`${c.base}/promotions/quote`, {
          method: 'POST',
          headers: { cookie: c.actors.sales.cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ code: skuPromo.code, channel: 'POS', items: [{ sku: otherProd.sku, quantity: 2 }] }),
        })
      ).status,
      422,
    );

    // Below minOrder -> 422
    const minPromo = await c.createActivePromo({ minOrder: '15000000.00' });
    assert.equal(
      (
        await fetch(`${c.base}/promotions/quote`, {
          method: 'POST',
          headers: { cookie: c.actors.sales.cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ code: minPromo.code, channel: 'POS', items: [{ sku: eligibleProd.sku, quantity: 1 }] }),
        })
      ).status,
      422,
    );

    // Buyer cannot quote POS channel -> 403
    const guest = await c.openGuestCart([{ sku: eligibleProd.sku, quantity: 1 }]);
    assert.equal(
      (
        await fetch(`${c.base}/promotions/quote`, {
          method: 'POST',
          headers: { cookie: guest.cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ code: minPromo.code, channel: 'POS' }),
        })
      ).status,
      403,
    );
  } finally {
    await c.app.close();
  }
});

test('UC23 applies promotion on online checkout, enforces quoteHash, replays idempotently, and prevents last-use oversell', async () => {
  const c = await setup();
  try {
    const prod = await c.createProduct('12000000.00', 5);
    const promo = await c.createActivePromo({
      discountType: 'PERCENTAGE',
      discountValue: '10.00',
      maxDiscount: '1500000.00',
      minOrder: '5000000.00',
      channelScope: 'ONLINE',
      maxUses: 1,
    });

    const buyer1 = await c.openGuestCart([{ sku: prod.sku, quantity: 1 }]);
    const buyer2 = await c.openGuestCart([{ sku: prod.sku, quantity: 1 }]);

    // Quote with code (preview does not consume the 1 available use!)
    const q1Res = await fetch(
      `${c.base}/orders/quote?fulfillmentMethod=PICKUP&promotionCode=${encodeURIComponent(promo.code)}`,
      { headers: { cookie: buyer1.cookie } },
    );
    assert.equal(q1Res.status, 200);
    const q1 = await q1Res.json();
    assert.equal(q1.promotionCode, promo.code);
    assert.equal(q1.discountAmount, '1200000.00');
    assert.equal(q1.subtotal, '12000000.00');
    assert.equal(q1.total, '10800000.00');

    const q2Res = await fetch(
      `${c.base}/orders/quote?fulfillmentMethod=PICKUP&promotionCode=${encodeURIComponent(promo.code)}`,
      { headers: { cookie: buyer2.cookie } },
    );
    assert.equal(q2Res.status, 200);
    const q2 = await q2Res.json();

    // Tampering quoteHash or promotionCode fails with 409
    const baseQuote = await (
      await fetch(`${c.base}/orders/quote?fulfillmentMethod=PICKUP`, { headers: { cookie: buyer1.cookie } })
    ).json();
    const mismatchRes = await fetch(`${c.base}/orders`, {
      method: 'POST',
      headers: { cookie: buyer1.cookie, 'content-type': 'application/json', 'x-csrf-token': buyer1.csrf, 'idempotency-key': randomUUID() },
      body: JSON.stringify({
        receiverName: 'Buyer One',
        receiverPhone: '0900000111',
        receiverEmail: 'b1@example.test',
        fulfillmentMethod: 'PICKUP',
        paymentPreference: 'PAY_AT_PICKUP',
        quoteHash: baseQuote.quoteHash,
        promotionCode: promo.code,
      }),
    });
    assert.equal(mismatchRes.status, 409);

    // Concurrent race for the single remaining maxUses = 1: exactly one wins (201), one fails (422)
    const key1 = randomUUID();
    const key2 = randomUUID();
    const [r1, r2] = await Promise.all([
      fetch(`${c.base}/orders`, {
        method: 'POST',
        headers: { cookie: buyer1.cookie, 'content-type': 'application/json', 'x-csrf-token': buyer1.csrf, 'idempotency-key': key1 },
        body: JSON.stringify({
          receiverName: 'Buyer One',
          receiverPhone: '0900000111',
          receiverEmail: 'b1@example.test',
          fulfillmentMethod: 'PICKUP',
          paymentPreference: 'PAY_AT_PICKUP',
          quoteHash: q1.quoteHash,
          promotionCode: promo.code,
        }),
      }),
      fetch(`${c.base}/orders`, {
        method: 'POST',
        headers: { cookie: buyer2.cookie, 'content-type': 'application/json', 'x-csrf-token': buyer2.csrf, 'idempotency-key': key2 },
        body: JSON.stringify({
          receiverName: 'Buyer Two',
          receiverPhone: '0900000222',
          receiverEmail: 'b2@example.test',
          fulfillmentMethod: 'PICKUP',
          paymentPreference: 'PAY_AT_PICKUP',
          quoteHash: q2.quoteHash,
          promotionCode: promo.code,
        }),
      }),
    ]);
    assert.deepEqual([r1.status, r2.status].sort(), [201, 422]);

    const winner = r1.status === 201 ? { buyer: buyer1, key: key1, quote: q1, res: r1 } : { buyer: buyer2, key: key2, quote: q2, res: r2 };
    const placed = await winner.res.json();
    assert.equal(placed.promotionCode, promo.code);
    assert.equal(placed.discountAmount, '1200000.00');
    assert.equal(placed.total, '10800000.00');

    // Replay same checkout key returns exact same result and does not double-count
    const replay = await fetch(`${c.base}/orders`, {
      method: 'POST',
      headers: {
        cookie: winner.buyer.cookie,
        'content-type': 'application/json',
        'x-csrf-token': winner.buyer.csrf,
        'idempotency-key': winner.key,
      },
      body: JSON.stringify({
        receiverName: winner.buyer === buyer1 ? 'Buyer One' : 'Buyer Two',
        receiverPhone: winner.buyer === buyer1 ? '0900000111' : '0900000222',
        receiverEmail: winner.buyer === buyer1 ? 'b1@example.test' : 'b2@example.test',
        fulfillmentMethod: 'PICKUP',
        paymentPreference: 'PAY_AT_PICKUP',
        quoteHash: winner.quote.quoteHash,
        promotionCode: promo.code,
      }),
    });
    assert.equal(replay.status, 201);
    assert.deepEqual(await replay.json(), placed);

    // Verify orders & order_items snapshot (UC52 order-level discount only, item discount = 0)
    const orderRow = (
      await c.db.query('SELECT promotion_id::text AS promotion_id, discount_amount::text AS discount_amount, total_amount::text AS total_amount FROM orders WHERE id=$1', [
        placed.id,
      ])
    ).rows[0];
    assert.equal(orderRow.promotion_id, promo.id);
    assert.equal(orderRow.discount_amount, '1200000.00');
    assert.equal(orderRow.total_amount, '10800000.00');
    const itemRow = (await c.db.query('SELECT discount_amount::text AS discount_amount FROM order_items WHERE order_id=$1', [placed.id])).rows[0];
    assert.equal(itemRow.discount_amount, '0.00');
  } finally {
    await c.app.close();
  }
});
