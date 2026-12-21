const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { setupWorkflowContext } = require('./helpers/workflow-fixture.cjs');

test('UC20 requires bank reconciliation for pickup and delivery without changing unpaid holds', async () => {
  const ctx = await setupWorkflowContext(['sales', 'accountant', 'user']);
  try {
    const product = await ctx.createAccessoryProduct({ price: '250000.00', quantity: 4 });
    async function place(method, preference) {
      await ctx.clearCart();
      assert.equal((await ctx.request('/carts/items', { sku: product.sku, quantity: 1 }, { actor: 'user' })).status, 201);
      const quote = await ctx.request(`/orders/quote?fulfillmentMethod=${method}`, undefined, { actor: 'user' });
      assert.equal(quote.status, 200);
      const response = await ctx.request('/orders', {
        receiverName: 'Bank gate fixture', receiverPhone: '0900000001',
        receiverEmail: `bank_gate_${randomUUID().slice(0, 8)}@example.test`,
        fulfillmentMethod: method, ...(method === 'DELIVERY' ? { shippingAddress: 'Isolated test address' } : {}),
        paymentPreference: preference, quoteHash: (await quote.json()).quoteHash,
      }, { actor: 'user' });
      assert.equal(response.status, 201);
      const order = (await ctx.db.query(`SELECT id::text AS id,total_amount::text AS total
        FROM orders WHERE code=$1`, [(await response.json()).code])).rows[0];
      assert.ok(order); return order;
    }
    async function snapshot(id) {
      return (await ctx.db.query(`SELECT row_to_json(o) AS order_row,
        (SELECT json_agg(r ORDER BY r.id) FROM inventory_reservations r JOIN order_items oi ON oi.id=r.order_item_id WHERE oi.order_id=o.id) AS holds,
        (SELECT json_agg(i ORDER BY i.product_id) FROM inventories i WHERE i.product_id=$2) AS inventory,
        (SELECT count(*)::int FROM audit_logs a WHERE a.entity='orders' AND a.entity_id=o.id) AS order_audits,
        (SELECT count(*)::int FROM payments p WHERE p.order_id=o.id) AS payments,
        (SELECT count(*)::int FROM cash_transactions c JOIN payments p ON c.source_type='PAYMENT' AND c.source_id=p.id WHERE p.order_id=o.id) AS cash
        FROM orders o WHERE o.id=$1`, [id, product.id])).rows[0];
    }
    for (const method of ['PICKUP', 'DELIVERY']) {
      const order = await place(method, 'BANK_TRANSFER');
      const before = await snapshot(order.id);
      const confirm = () => ctx.request(`/staff/orders/${order.id}/confirm`, undefined, { actor: 'sales', method: 'PATCH' });
      assert.equal((await ctx.request(`/staff/orders/${order.id}/confirm`, undefined, { actor: 'user', method: 'PATCH' })).status, 403);
      assert.equal((await ctx.request(`/staff/orders/${order.id}/confirm`, undefined, { actor: 'sales', method: 'PATCH', csrf: 'wrong-token' })).status, 403);
      assert.equal((await confirm()).status, 409, `${method}: unpaid transfer must block confirmation`);
      assert.deepEqual(await snapshot(order.id), before, 'Denied confirmation preserves order, holds, inventory, audit, payments and cash');
      const paid = await ctx.request(`/staff/payments/${order.id}/bank-transfer`, {
        amount: order.total.replace(/\.00$/, ''), bankReference: `BG${randomUUID().replaceAll('-', '')}`,
        evidenceNote: 'Isolated test bank statement confirmed by Accountant',
      }, { actor: 'accountant' });
      assert.equal(paid.status, 201);
      assert.equal((await paid.json()).paymentStatus, 'PAID');
      assert.equal((await confirm()).status, 200);
      const first = await snapshot(order.id);
      assert.equal(first.order_row.status, 'CONFIRMED');
      assert.equal((await (await confirm()).json()).changed, false);
      assert.deepEqual(await snapshot(order.id), first, 'Confirmation replay has no additional effects');
    }
    const pickup = await place('PICKUP', 'PAY_AT_PICKUP');
    assert.equal((await ctx.request(`/staff/orders/${pickup.id}/confirm`, undefined, { actor: 'sales', method: 'PATCH' })).status, 200);
    assert.equal((await snapshot(pickup.id)).order_row.payment_status, 'UNPAID');
  } finally { await ctx.app.close(); }
});
