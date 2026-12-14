'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { scryptSync, timingSafeEqual } = require('node:crypto');
const path = require('node:path');
const {
  formatCredentialsFile,
  generateTemporaryPassword,
  hashScryptPassword,
  parseBootstrapArgs,
} = require('./bootstrap-neon-demo.cjs');
const {
  DEMO_ACCOUNTS_1B,
  DEMO_CATALOG_2A,
  currentVietnamMonth,
  validateDemoDatasetSpec,
} = require('./demo-foundation-data.cjs');

test('1B + 2A dataset spec covers all 8 demo accounts with unique non-public usernames and balanced catalog', () => {
  const summary = validateDemoDatasetSpec();
  assert.equal(summary.rolesCount, 9);
  assert.equal(summary.permissionsCount, 64);
  assert.equal(summary.settingsCount, 28);
  assert.equal(summary.accountsCount, 8);
  assert.equal(summary.productsCount, 6);
  assert.equal(summary.vehicleUnitsCount, 12);
  assert.equal(DEMO_ACCOUNTS_1B.every((a) => !/^demo_/i.test(a.username)), true);
  assert.equal(DEMO_CATALOG_2A.products.every((p) => p.name.startsWith('[DEMO]')), true);
  assert.match(currentVietnamMonth(new Date('2026-12-14T18:00:00Z')), /^\d{4}-\d{2}$/);
});

test('bootstrap arg parser enforces private file names and Neon safety', () => {
  assert.throws(() => parseBootstrapArgs([]));
  assert.throws(() => parseBootstrapArgs(['--apply', 'backend/.env', 'neondb']));
  assert.throws(() =>
    parseBootstrapArgs([
      '--apply',
      'backend/.env.release.private',
      'neondb',
      'docs/submission/passwords.txt',
    ]),
  );

  const parsed = parseBootstrapArgs([
    '--apply',
    'D:\\TKWeb\\EcoBike Manager\\backend\\.env.release.private',
    'neondb',
  ]);
  assert.equal(parsed.apply, true);
  assert.equal(parsed.expectedDatabase, 'neondb');
  assert.ok(parsed.credsPath.endsWith(`${path.sep}.env.demo-credentials.private`));
});

test('generated temporary passwords satisfy backend scrypt verification and password policy', async () => {
  const p1 = generateTemporaryPassword();
  const p2 = generateTemporaryPassword();
  assert.notEqual(p1, p2);
  assert.notEqual(p1, 'Demo@1234');
  assert.notEqual(p1, 'Temp@1234');
  assert.ok(p1.length >= 16 && p1.length <= 64);

  const envelope = await hashScryptPassword(p1);
  const parts = envelope.split('$');
  assert.equal(parts.length, 7);
  assert.equal(parts.slice(0, 5).join('$'), 'scrypt$v1$32768$8$3');

  const salt = Buffer.from(parts[5], 'base64url');
  const expectedKey = Buffer.from(parts[6], 'base64url');
  const verifiedKey = scryptSync(p1, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  assert.equal(timingSafeEqual(expectedKey, verifiedKey), true);

  const rendered = formatCredentialsFile({
    database: 'neondb',
    mode: '1B+2A',
    generatedAt: '2026-12-14T00:00:00.000Z',
    expiresAtIso: '2026-12-15T00:00:00.000Z',
    credentials: [
      {
        roleCode: 'ADMIN',
        username: 'ecobike_admin',
        email: 'ecobike-admin@example.test',
        password: p1,
        note: 'Genesis ADMIN',
      },
    ],
  });
  assert.match(rendered, /TEMP_PASSWORD=/);
  assert.match(rendered, /ecobike_admin/);
});
