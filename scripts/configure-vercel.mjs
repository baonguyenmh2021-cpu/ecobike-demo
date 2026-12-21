import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

export function buildVercelConfig(origin) {
  if (!origin || /REPLACE|YOUR_|CHANGE_ME/i.test(origin)) throw new Error('A real public API origin is required.');
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      url.pathname !== '/' || /^(localhost|127\.|0\.|\[?::1\]?)/i.test(url.hostname) ||
      url.hostname.endsWith('.local')) throw new Error('API origin must be public HTTPS without a path, credentials or query.');
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    framework: null,
    installCommand: 'npm ci --include=dev --ignore-scripts',
    buildCommand: 'npm run build --workspace frontend',
    outputDirectory: 'frontend/dist',
    rewrites: [
      {source: '/api/:path*', destination: `${url.origin}/api/:path*`},
      {source: '/:path*', destination: '/index.html'},
    ],
    headers: [
      {source: '/api/:path*', headers: [{key: 'Cache-Control', value: 'private, no-store'}]},
      {source: '/:path*', headers: [
        {key: 'X-Content-Type-Options', value: 'nosniff'},
        {key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin'},
      ]},
    ],
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = buildVercelConfig(process.argv[2]);
  const target = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'vercel.json');
  await writeFile(target, JSON.stringify(config, null, 2) + '\n');
  console.log('Generated vercel.json for the reviewed public API. No credentials written.');
}
