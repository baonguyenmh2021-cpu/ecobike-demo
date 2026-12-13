const assert = require('node:assert/strict');
const {test} = require('node:test');
const {normalizeDraftCancellation} = require('../dist/modules/procurement/purchase-draft-policy');

test('UC31 cancellation intent normalizes only surrounding whitespace and preserves meaningful multiline Unicode',()=>{
  assert.deepEqual(normalizeDraftCancellation(1,'  Không tiếp tục đơn\nLý do đã đối soát  '),{expectedVersion:1,reason:'Không tiếp tục đơn\nLý do đã đối soát'});
  assert.deepEqual(normalizeDraftCancellation(2147483647,'x'.repeat(1000)),{expectedVersion:2147483647,reason:'x'.repeat(1000)});
});
test('UC31 cancellation rejects coercion, fractional/out-of-range versions and unsafe/short/oversized reasons',()=>{
  for(const version of [0,-1,1.5,NaN,Infinity,2147483648,'1',null,undefined]) assert.throws(()=>normalizeDraftCancellation(version,'Valid reason'),error=>error.getStatus()===400);
  for(const reason of ['', '    ', 'four', null, {}, 'x'.repeat(1001), 'Bad\u0000reason', 'Bad\u0007reason', 'Bad\u007freason']) assert.throws(()=>normalizeDraftCancellation(1,reason),error=>error.getStatus()===400);
});
test('UC31 reason limits count Unicode characters consistently with DTO validation, without truncating intent',()=>{
  const character=String.fromCodePoint(0x1f6b2),reason=character.repeat(1000);
  assert.equal(normalizeDraftCancellation(2,reason).reason,reason);
  assert.throws(()=>normalizeDraftCancellation(2,character.repeat(4)),error=>error.getStatus()===400);
  assert.throws(()=>normalizeDraftCancellation(2,character.repeat(1001)),error=>error.getStatus()===400);
});
