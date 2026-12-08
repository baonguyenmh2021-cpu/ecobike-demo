const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../../dist/app.module');
const { DatabaseService } = require('../../dist/database/database.service');
const { configureHttpApp } = require('../../dist/common/bootstrap/configure-http-app');
const { listenHttp } = require('./listen-http.cjs');

const DEFAULT_ACTORS = ['sales', 'manager', 'warehouse', 'tech', 'accountant', 'owner', 'admin', 'user'];

function cents(value) {
  const [whole, frac = ''] = String(value).split('.');
  const sign = whole.startsWith('-') ? -1n : 1n;
  const absWhole = whole.replace(/^-/, '');
  return sign * (BigInt(absWhole || '0') * 100n + BigInt(frac.padEnd(2, '0').slice(0, 2)));
}

function money(value) {
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

async function setupWorkflowContext(actorNames = DEFAULT_ACTORS) {
  assert.match(process.env.DB_NAME ?? '', /^ecobike_test_codex_[a-z0-9_]+$/);
  assert.ok(['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1'));
  assert.notEqual(process.env.INVENTORY_ALERT_WORKER_ENABLED, 'true');
  assert.notEqual(process.env.PRICING_WORKER_ENABLED, 'true');
  assert.notEqual(process.env.HOLD_SWEEP_ENABLED, 'true');
  assert.notEqual(process.env.NOTIFICATION_WORKER_ENABLED, 'true');

  if (!process.env.OTP_SECRET) {
    process.env.OTP_SECRET = 'test-only-workflow-secret-of-at-least-32-characters';
  }

  const app = await NestFactory.create(AppModule, { logger: false });
  configureHttpApp(app);
  await listenHttp(app);

  try {
    const db = app.get(DatabaseService);
    assert.equal(
      (await db.query('SELECT current_database() AS name')).rows[0].name,
      process.env.DB_NAME,
    );

    const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
    const actors = {};

    const loginAs = async (identifier, password = 'Demo@1234') => {
      const r = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      assert.equal(r.status, 200, `Login failed for ${identifier}`);
      const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
      const me = await (await fetch(`${base}/auth/me`, { headers: { cookie } })).json();
      return { cookie, ...me };
    };

    for (const name of actorNames) {
      actors[name] = await loginAs(`demo_${name}`);
    }

    const request = (path, body, options = {}) => {
      const a = options.actor ? actors[options.actor] : null;
      const headers = {
        'content-type': 'application/json',
        ...(options.cookie ? { cookie: options.cookie } : a ? { cookie: a.cookie } : {}),
        ...(options.csrf !== undefined
          ? options.csrf
            ? { 'x-csrf-token': options.csrf }
            : {}
          : a?.csrfToken
            ? { 'x-csrf-token': a.csrfToken }
            : {}),
        ...(options.key === false
          ? {}
          : { 'idempotency-key': options.key ?? randomUUID() }),
      };

      return fetch(`${base}${path}`, {
        method: options.method ?? (body === undefined ? 'GET' : 'POST'),
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    };

    const createVehicleProduct = async (opts = {}) => {
      const price = opts.price ?? '10000000.00';
      const cost = opts.cost ?? '7000000.00';
      const stockQty = opts.quantity ?? 1;
      const sku = `WFV_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      const prod = (
        await db.query(
          `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
             list_price,cost_price_reference,warranty_months,battery_warranty_months,
             warranty_policy_version,status,description,color)
           SELECT $1,$2,'VEHICLE',category_id,brand_id,vehicle_type_id,
             $3,$4,12,6,
             COALESCE(warranty_policy_version, (SELECT version_code FROM warranty_policies ORDER BY id LIMIT 1)),
             'ACTIVE',description,color
           FROM products WHERE status='ACTIVE' AND product_kind='VEHICLE' ORDER BY id LIMIT 1
           RETURNING id::text AS id, sku, list_price::text AS list_price, warranty_policy_version`,
          [sku, `WF Vehicle ${sku}`, price, cost],
        )
      ).rows[0];
      assert.ok(prod, 'Need an active seeded VEHICLE product template');

      await db.query(
        'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity,average_unit_cost) VALUES ($1,$2,0,0,$3,$4)',
        [prod.id, stockQty, opts.minQuantity ?? 1, cost],
      );

      const units = [];
      for (let i = 0; i < stockQty; i += 1) {
        const unit = (
          await db.query(
            `INSERT INTO vehicle_units(product_id,frame_number,status,actual_cost)
             VALUES ($1,$2,'AVAILABLE',$3) RETURNING id::text AS id, frame_number`,
            [prod.id, `WFFRM-${randomUUID().slice(0, 8).toUpperCase()}`, cost],
          )
        ).rows[0];
        await db.query(
          `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
             source_type,source_id,operation_key,actor_id)
           VALUES ($1,$2,'OPENING',1,$3,'WORKFLOW_FIXTURE',$4,$5,$6)`,
          [prod.id, unit.id, cost, prod.id, `wf-open:${prod.id}:${i}`, actors.warehouse?.user?.id ?? null],
        );
        units.push(unit);
      }
      return { prod, units };
    };

    const createAccessoryProduct = async (opts = {}) => {
      const price = opts.price ?? '500000.00';
      const cost = opts.cost ?? '300000.00';
      const stockQty = opts.quantity ?? 5;
      const sku = `WFA_${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      const prod = (
        await db.query(
          `INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
             list_price,cost_price_reference,status,description,color)
           SELECT $1,$2,'ACCESSORY',category_id,brand_id,NULL,
             $3,$4,'ACTIVE',description,color
           FROM products WHERE status='ACTIVE' ORDER BY id LIMIT 1
           RETURNING id::text AS id, sku, list_price::text AS list_price`,
          [sku, `WF Accessory ${sku}`, price, cost],
        )
      ).rows[0];
      await db.query(
        'INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity,average_unit_cost) VALUES ($1,$2,0,0,$3,$4)',
        [prod.id, stockQty, opts.minQuantity ?? 2, cost],
      );
      if (stockQty > 0) {
        await db.query(
          `INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,
             source_type,source_id,operation_key,actor_id)
           VALUES ($1,NULL,'OPENING',$2,$3,'WORKFLOW_FIXTURE',$4,$5,$6)`,
          [prod.id, stockQty, cost, prod.id, `wf-open-acc:${prod.id}`, actors.warehouse?.user?.id ?? null],
        );
      }
      return prod;
    };

    const clearCart = async (actor = 'user') => {
      const res = await request('/carts', undefined, { actor });
      assert.equal(res.status, 200);
      const cart = await res.json();
      for (const item of cart.items ?? []) {
        const del = await request(`/carts/items/${encodeURIComponent(item.sku)}`, undefined, {
          actor,
          method: 'DELETE',
        });
        assert.equal(del.status, 200);
      }
    };

    const createAndActivatePromo = async (productIds, overrides = {}) => {
      const discountType = overrides.discountType ?? 'PERCENTAGE';
      const createRes = await request(
        '/promotions',
        {
          code: `WFPR_${randomUUID().slice(0, 8).toUpperCase()}`,
          discountType,
          discountValue: '10.00',
          startDate: new Date(Date.now() - 3600 * 1000).toISOString(),
          endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          minOrder: '500000.00',
          maxDiscount: discountType === 'FIXED' ? null : '1000000.00',
          channelScope: 'ALL',
          maxUses: 10,
          stackable: false,
          scopeType: 'SKU',
          isPublic: true,
          productIds,
          ...overrides,
        },
        { actor: 'manager' },
      );
      assert.equal(createRes.status, 201);
      const draft = await createRes.json();
      const actRes = await request(
        `/promotions/${draft.id}/activate`,
        {
          expectedRevision: draft.revision,
          reason: 'Manager activates workflow promotion campaign',
        },
        { actor: 'manager' },
      );
      assert.equal(actRes.status, 201);
      return actRes.json();
    };

    return {
      app,
      db,
      base,
      actors,
      loginAs,
      request,
      clearCart,
      createVehicleProduct,
      createAccessoryProduct,
      createAndActivatePromo,
      cents,
      money,
    };
  } catch (err) {
    await app.close();
    throw err;
  }
}

module.exports = {
  setupWorkflowContext,
  cents,
  money,
};
