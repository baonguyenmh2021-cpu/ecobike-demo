import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildVercelConfig} from './configure-vercel.mjs';

test('Vercel sends API to the reviewed backend before SPA fallback, without credentials or public caching', () => {
  const config = buildVercelConfig('https://ecobike-example.onrender.com/');
  assert.deepEqual(config.rewrites[0], {source:'/api/:path*',destination:'https://ecobike-example.onrender.com/api/:path*'});
  assert.equal(config.rewrites[1].destination, '/index.html');
  assert.equal(config.outputDirectory, 'frontend/dist');
  assert.equal(config.headers[0].headers[0].value, 'private, no-store');
  assert.equal(config.installCommand, 'npm ci --include=dev --ignore-scripts');
});
test('Vercel config refuses incomplete, credential-bearing and local API destinations', () => {
  for (const origin of ['',undefined,'https://REPLACE.onrender.com','http://api.example.test',
    'https://localhost','https://127.0.0.1','https://[::1]',
    'https://user:secret@api.example.test','https://api.example.test/api',
    'https://api.example.test/?token=secret','https://api.example.test/#token']) {
    assert.throws(() => buildVercelConfig(origin));
  }
});
