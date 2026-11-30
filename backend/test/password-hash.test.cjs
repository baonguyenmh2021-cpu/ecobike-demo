const assert = require('node:assert/strict');
const { test } = require('node:test');
const { PasswordHashService } = require('../dist/modules/auth/password-hash.service.js');

test('scrypt hashes use unique salts and reject wrong passwords', async () => {
  const service = new PasswordHashService();
  const first = await service.hash('Changed@12345');
  const second = await service.hash('Changed@12345');
  assert.notEqual(first, second);
  assert.match(first, /^scrypt\$v1\$32768\$8\$3\$/);
  assert.equal(await service.verify('Changed@12345', first), true);
  assert.equal(await service.verify('wrong', first), false);
  assert.equal(await service.verify('Changed@12345', 'invalid'), false);
});
