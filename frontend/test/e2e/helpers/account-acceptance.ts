import { expect, type Page } from '@playwright/test';
import { Pool } from 'pg';
import { createRequire } from 'node:module';

const { notificationText } = createRequire(import.meta.url)('../../../../backend/dist/modules/auth/otp-crypto');

export function monitor(page: Page) {
  const errors: string[] = [];
  let expected: { pattern: RegExp; method: string; kind: number | 'abort'; seen: number } | null = null;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (r) => {
    if (expected?.kind === 'abort' && expected.method === r.method() && expected.pattern.test(r.url())) { expected.seen++; return; }
    errors.push(`network: ${r.url()}`);
  });
  page.on('response', (r) => {
    if (r.status() < 400) return;
    if (expected?.kind === r.status() && expected.method === r.request().method() && expected.pattern.test(r.url())) { expected.seen++; return; }
    errors.push(`http ${r.status()}: ${r.url()}`);
  });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (expected && expected.pattern.test(m.location().url) && (expected.kind === 'abort'
      ? m.text().includes('net::ERR_FAILED') : m.text().includes(`status of ${expected.kind}`))) return;
    errors.push(`console: ${m.text()}`);
  });
  return {
    errors,
    async step(kind: number | 'abort', method: string, pattern: RegExp, action: () => Promise<void>) {
      const rule = { kind, method, pattern, seen: 0 }; expected = rule;
      try { await action(); expect(rule.seen).toBe(1); }
      finally { expected = null; }
    },
  };
}

export async function poolFor(page: Page) {
  const database = process.env.DB_NAME ?? '', host = process.env.DB_HOST ?? '';
  expect(database).toMatch(/^ecobike_test_codex_[a-z0-9_]+$/);
  expect(['127.0.0.1', 'localhost']).toContain(host);
  expect((process.env.OTP_SECRET ?? '').length >= 32).toBe(true);
  for (const key of ['PRICING_WORKER_ENABLED', 'INVENTORY_ALERT_WORKER_ENABLED', 'NOTIFICATION_WORKER_ENABLED', 'HOLD_SWEEP_ENABLED']) expect(process.env[key]).toBe('false');
  expect((await (await page.request.get('/api/health/database')).json()).database.database).toBe(database);
  const pool = new Pool({ host, database, port: Number(process.env.DB_PORT ?? 5432), user: process.env.DB_USER, password: process.env.DB_PASSWORD });
  expect((await pool.query('SELECT current_database() AS name')).rows[0].name).toBe(database);
  return pool;
}

export async function codeFor(pool: Pool, id: string, prefix: string) {
  const body = (await pool.query(`SELECT n.body FROM notifications n WHERE n.user_id=$1 AND n.event_key LIKE $2 ORDER BY n.id DESC LIMIT 1`, [id, prefix])).rows[0]?.body;
  if (!body) throw new Error('Missing isolated test outbox entry');
  const code = notificationText(body).match(/\b\d{6}\b/)?.[0];
  expect(Boolean(code && /^\d{6}$/.test(code))).toBe(true);
  return code as string;
}
