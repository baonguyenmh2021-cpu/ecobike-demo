const assert = require('node:assert/strict');
const { test } = require('node:test');
const { PermissionGuard } = require('../dist/modules/auth/permission.guard.js');

test('permission guard rejects missing effective permission', () => {
  const reflector = { getAllAndOverride: () => ['UC64'] };
  const guard = new PermissionGuard(reflector);
  const context = (permissions) => ({
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => ({ auth: { permissions } }) }),
  });
  assert.equal(guard.canActivate(context(['UC64'])), true);
  assert.throws(() => guard.canActivate(context(['UC02', 'UC03'])),
    { name: 'ForbiddenException' });
  assert.throws(() => guard.canActivate(context([])),
    { name: 'ForbiddenException' });
});
