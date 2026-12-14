'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');

function targetUrl(raw, expectedDatabase) {
  const u = new URL(raw);
  if (!['postgres:', 'postgresql:'].includes(u.protocol) ||
      !/^ep-[a-z0-9-]+\.(?:[a-z0-9-]+\.)*neon\.tech$/.test(u.hostname) ||
      (u.port && u.port !== '5432') || !u.username || !u.password ||
      !expectedDatabase || expectedDatabase === 'ecobike_db' ||
      expectedDatabase.startsWith('ecobike_test_') ||
      decodeURIComponent(u.pathname.slice(1)) !== expectedDatabase) {
    throw new Error('UNEXPECTED_NEON_DEMO_TARGET');
  }
  u.searchParams.set('sslmode', 'verify-full');
  u.searchParams.delete('uselibpqcompat');
  return u.toString();
}

function baselineBody(sql) {
  const names = [...sql.matchAll(/^CREATE TABLE (\w+)\s*\(/gm)].map(m => m[1]);
  if (names.length !== 57 || new Set(names).size !== 57 ||
      /^\s*(?:DROP|TRUNCATE)\b/im.test(sql) ||
      (sql.match(/^BEGIN;\s*$/gm) || []).length !== 1 ||
      (sql.match(/^COMMIT;\s*$/gm) || []).length !== 1 ||
      !/COMMIT;\s*$/.test(sql)) throw new Error('UNEXPECTED_BASELINE');
  // Keep the original DDL and empty-database guard; own the outer transaction
  // so the exact table set can be checked before any commit.
  return {names: names.sort(), body: sql.replace(/^BEGIN;\s*$/m, '').replace(/COMMIT;\s*$/, '')};
}

async function main(args) {
  const apply = args[0] === '--apply';
  if (args.length !== 3 || !['--apply', '--check'].includes(args[0])) {
    throw new Error('Usage: init-neon-demo.cjs --check|--apply PRIVATE_ENV EXPECTED_DATABASE');
  }
  const privatePath = path.resolve(args[1]);
  if (!/\.env\.release\.private$/.test(privatePath)) throw new Error('EXPECTED_PRIVATE_RELEASE_FILE');
  const env = require('dotenv').parse(fs.readFileSync(privatePath));
  const connectionString = targetUrl(env.DEMO_DATABASE_URL, args[2]);
  const schema = fs.readFileSync(path.resolve(__dirname, '../database/migrations/001_schema.sql'), 'utf8');
  const baseline = baselineBody(schema);
  const {Client} = require('pg');
  const c = new Client({connectionString, connectionTimeoutMillis:15000, query_timeout:60000});
  try {
    await c.connect();
    await c.query(apply ? 'BEGIN' : 'BEGIN READ ONLY');
    await c.query("SET LOCAL lock_timeout = '5s'");
    if (apply) await c.query("SELECT pg_advisory_xact_lock(hashtext('ecobike:empty-demo-bootstrap'))");
    const target = (await c.query('SELECT current_database() AS name')).rows[0].name;
    if (target !== args[2] || target === 'ecobike_db') throw new Error('DATABASE_IDENTITY_MISMATCH');
    const readTables = async () => (await c.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r => r.tablename);
    const before = await readTables();
    const objects = Number((await c.query("SELECT count(*) AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','S','f')")).rows[0].n);
    if (objects !== 0) throw new Error('DEMO_DATABASE_NOT_EMPTY');
    if (apply) {
      await c.query(baseline.body);
      const after = await readTables();
      if (JSON.stringify(after) !== JSON.stringify(baseline.names)) throw new Error('BASELINE_TABLE_SET_MISMATCH');
      await c.query('COMMIT');
    } else await c.query('ROLLBACK');
    console.log(JSON.stringify({provider:'Neon', database:target, mode:apply?'INITIALIZED':'READ_ONLY_CHECK',
      tablesBefore:before.length, tablesAfter:apply?57:before.length, seeded:false,
      schemaSha256:createHash('sha256').update(schema).digest('hex')}));
  } catch (e) {
    await c.query('ROLLBACK').catch(()=>{});
    throw e;
  } finally { await c.end(); }
}

module.exports = {targetUrl, baselineBody};
if (require.main === module) main(process.argv.slice(2)).catch(e => {
  // Never print connection strings, SQL/provider error details or credentials.
  const safe = /^[A-Z_]+$/.test(e.message || '') ? e.message : 'CONNECTION_OR_INITIALIZATION_FAILED';
  console.error(JSON.stringify({success:false, reason:safe, code:/^[A-Z0-9_]+$/.test(e.code||'')?e.code:undefined}));
  process.exitCode=1;
});
