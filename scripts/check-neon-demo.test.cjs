'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { CORE_COUNTS_SQL, assertReadOnlyCheckArgs } = require('./check-neon-demo.cjs');
const {
  CORE_SYSTEM_SETTINGS,
  PERMISSIONS,
  ROLES,
  ROLE_GRANTS,
  validateFoundationSpec,
} = require('./demo-foundation-data.cjs');

test('check-neon-demo rejects non-private files or invalid flags', () => {
  assert.throws(() => assertReadOnlyCheckArgs([]));
  assert.throws(() => assertReadOnlyCheckArgs(['--apply', 'backend/.env.release.private', 'neondb']));
  assert.throws(() => assertReadOnlyCheckArgs(['--check', 'backend/.env', 'neondb']));
  const parsed = assertReadOnlyCheckArgs(['--check', 'backend/.env.release.private', 'neondb']);
  assert.equal(parsed.expectedDatabase, 'neondb');
  assert.ok(parsed.privatePath.endsWith(`${path.sep}.env.release.private`));
  assert.match(CORE_COUNTS_SQL, /FROM public\.roles/);
  assert.match(CORE_COUNTS_SQL, /FROM public\.users/);
});

test('foundation RBAC and system settings registry preserves Owner/Admin boundaries and complete settings', () => {
  const summary = validateFoundationSpec();
  assert.equal(summary.rolesCount, 9);
  assert.equal(summary.permissionsCount, 64);
  assert.equal(summary.settingsCount, 28);
  assert.equal(ROLES.filter((r) => r.isAbstract).length, 1);
  assert.equal(PERMISSIONS.length, 64);

  // OWNER keeps UC54..UC59 and never inherits ADMIN grants UC60..UC64
  assert.deepEqual(ROLE_GRANTS.OWNER, ['UC54', 'UC55', 'UC56', 'UC57', 'UC58', 'UC59']);
  assert.deepEqual(ROLE_GRANTS.ADMIN, ['UC60', 'UC61', 'UC62', 'UC63', 'UC64']);
  assert.deepEqual(ROLE_GRANTS.ACCOUNT_USER, ['UC02', 'UC03']);

  const keys = new Set(CORE_SYSTEM_SETTINGS.map(([k]) => k));
  for (const required of ['TEMP_PASSWORD_HOURS', 'HOLD_TTL_MINUTES', 'MANAGER_PO_LIMIT', 'OTP_MAX_SENDS']) {
    assert.ok(keys.has(required), `missing setting ${required}`);
  }
});
