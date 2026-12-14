'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { baselineBody, targetUrl } = require('./init-neon-demo.cjs');

const CORE_COUNTS_SQL = `
SELECT
  (SELECT count(*)::int FROM public.roles) AS roles,
  (SELECT count(*)::int FROM public.permissions) AS permissions,
  (SELECT count(*)::int FROM public.role_inheritance) AS role_inheritance,
  (SELECT count(*)::int FROM public.role_permissions) AS role_permissions,
  (SELECT count(*)::int FROM public.system_settings) AS system_settings,
  (SELECT count(*)::int FROM public.users) AS users,
  (SELECT count(*)::int FROM public.employees) AS employees,
  (SELECT count(*)::int FROM public.products) AS products,
  (SELECT count(*)::int FROM public.orders) AS orders,
  (SELECT count(*)::int FROM public.notifications) AS notifications
`;

function assertReadOnlyCheckArgs(args) {
  if (args.length !== 3 || args[0] !== '--check') {
    throw new Error('Usage: check-neon-demo.cjs --check PRIVATE_ENV EXPECTED_DATABASE');
  }
  const privatePath = path.resolve(args[1]);
  if (!/\.env\.release\.private$/.test(privatePath)) {
    throw new Error('EXPECTED_PRIVATE_RELEASE_FILE');
  }
  return { privatePath, expectedDatabase: args[2] };
}

async function readNeonStatus(privatePath, expectedDatabase) {
  const env = require('dotenv').parse(fs.readFileSync(privatePath, 'utf8'));
  const connectionString = targetUrl(env.DEMO_DATABASE_URL, expectedDatabase);
  const schemaPath = path.resolve(__dirname, '../database/migrations/001_schema.sql');
  const expected = baselineBody(fs.readFileSync(schemaPath, 'utf8'));

  const { Client } = require('pg');
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 15000,
    query_timeout: 30000,
  });

  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL lock_timeout = '5s'");

    const dbRow = (await client.query('SELECT current_database() AS name')).rows[0];
    if (!dbRow || dbRow.name !== expectedDatabase || dbRow.name === 'ecobike_db') {
      throw new Error('DATABASE_IDENTITY_MISMATCH');
    }

    const tables = (
      await client.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
      )
    ).rows.map((r) => r.tablename);
    const viewsCount = Number(
      (
        await client.query(
          "SELECT count(*)::int AS n FROM information_schema.views WHERE table_schema = 'public'",
        )
      ).rows[0].n,
    );
    const constraintsCount = Number(
      (
        await client.query(
          "SELECT count(*)::int AS n FROM information_schema.table_constraints WHERE table_schema = 'public'",
        )
      ).rows[0].n,
    );

    const exactBaseline = JSON.stringify(tables) === JSON.stringify(expected.names);
    const counts = exactBaseline ? (await client.query(CORE_COUNTS_SQL)).rows[0] : null;
    await client.query('ROLLBACK');

    return {
      provider: 'Neon',
      database: dbRow.name,
      mode: 'READ_ONLY_STATUS',
      sslMode: 'verify-full',
      tablesCount: tables.length,
      exactBaselineTables: exactBaseline,
      viewsCount,
      constraintsCount,
      counts,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

if (require.main === module) {
  Promise.resolve()
    .then(async () => {
      const { privatePath, expectedDatabase } = assertReadOnlyCheckArgs(process.argv.slice(2));
      const report = await readNeonStatus(privatePath, expectedDatabase);
      console.log(JSON.stringify(report));
    })
    .catch((error) => {
      const safe =
        error && /^[A-Z0-9_]+$/.test(error.message || '')
          ? error.message
          : 'NEON_STATUS_CHECK_FAILED';
      const code =
        error && typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)
          ? error.code
          : undefined;
      console.error(JSON.stringify({ success: false, reason: safe, code }));
      process.exitCode = 1;
    });
}

module.exports = { CORE_COUNTS_SQL, assertReadOnlyCheckArgs, readNeonStatus };
