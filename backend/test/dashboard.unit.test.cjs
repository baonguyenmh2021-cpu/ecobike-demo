const { test } = require('node:test');
const assert = require('node:assert/strict');
const { dashboardQuery, DASHBOARD_KPIS } = require('../dist/modules/dashboard/dashboard.query');
const {
  decimalToCents,
  centsToDecimal,
  sumDecimals,
  subtractDecimals,
  sumIntegers,
} = require('../dist/modules/reporting/report-decimal');

test('UC54 dashboard query defaults to Vietnam calendar month and stable KPI order', () => {
  assert.deepEqual(dashboardQuery({}, new Date('2026-11-30T17:00:00Z')), {
    from: '2026-12-01',
    to: '2027-01-01',
    channel: 'ALL',
    kpis: [...DASHBOARD_KPIS],
  });

  assert.deepEqual(
    dashboardQuery({
      from: '2026-11-01',
      to: '2026-12-01',
      channel: 'POS',
      kpis: 'approvals,revenue',
    }),
    {
      from: '2026-11-01',
      to: '2026-12-01',
      channel: 'POS',
      kpis: ['revenue', 'approvals'],
    },
  );
});

for (const bad of [
  { channel: 'BANK' },
  { channel: ['ONLINE', 'POS'] },
  { from: '2026-02-30' },
  { from: '2026-12-01', to: '2026-11-01' },
  { kpis: '' },
  { kpis: 'profit' },
  { kpis: 'revenue,revenue' },
  { kpis: ['revenue', 'cash'] },
  { page: '1' },
  { actor: 'OWNER' },
]) {
  test('UC54 rejects invalid query ' + JSON.stringify(bad), () => {
    assert.throws(() => dashboardQuery(bad), (err) => err.getStatus() === 400);
  });
}

test('UC54 exact decimal and integer composition avoids float precision loss', () => {
  assert.equal(decimalToCents('9999999999999999.99'), 999999999999999999n);
  assert.equal(centsToDecimal(-123456n), '-1234.56');
  assert.equal(
    sumDecimals(['9999999999999999.99', '0.01', '-20.00']),
    '9999999999999980.00',
  );
  assert.equal(subtractDecimals('106.00', '128.00'), '-22.00');
  assert.equal(sumIntegers(['12', 8, '0']), '20');
  assert.throws(() => decimalToCents('1e20'), RangeError);
  assert.throws(() => sumIntegers(['1.5']), RangeError);
});
