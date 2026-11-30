require('reflect-metadata');

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { NestFactory } = require('@nestjs/core');

// Only affect this test process.
process.env.DB_POOL_MAX = '1';

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(
    process.env.DB_NAME ?? '',
) || !['127.0.0.1', 'localhost'].includes(
    process.env.DB_HOST ?? '127.0.0.1',
)) {
    throw new Error(
        'Transaction integration test requires a local ecobike_test_codex_* database',
    );
}

const { AppModule } = require('../dist/app.module.js');

const {
    DatabaseService,
} = require('../dist/database/database.service.js');

const {
    TransactionService,
} = require('../dist/database/transaction.service.js');

test('PostgreSQL transaction integration', async () => {
    const app = await NestFactory.createApplicationContext(
        AppModule,
        {
            logger: ['error', 'warn'],
        },
    );

    try {
        const database = app.get(DatabaseService);
        const transaction = app.get(TransactionService);

        // Prepare a temporary table.
        await database.query(`
      CREATE TEMP TABLE ecobike_transaction_probe (
        id INTEGER PRIMARY KEY,
        amount INTEGER NOT NULL
      )
      ON COMMIT PRESERVE ROWS
    `);

        // TEST 01 - COMMIT
        await transaction.run(async (client) => {
            await client.query(`
        INSERT INTO pg_temp.ecobike_transaction_probe
        VALUES (1, 100)
      `);
        });

        const committed = await database.query(`
      SELECT amount
      FROM pg_temp.ecobike_transaction_probe
      WHERE id = 1
    `);

        assert.equal(committed.rows[0].amount, 100);

        console.log('PASS: COMMIT');

        // TEST 02 - ROLLBACK
        await assert.rejects(
            transaction.run(async (client) => {
                await client.query(`
          INSERT INTO pg_temp.ecobike_transaction_probe
          VALUES (2, 200)
        `);

                throw new Error('Forced test failure');
            }),
            /Forced test failure/,
        );

        const rolledBack = await database.query(`
      SELECT COUNT(*)::int AS total
      FROM pg_temp.ecobike_transaction_probe
      WHERE id = 2
    `);

        assert.equal(rolledBack.rows[0].total, 0);

        console.log('PASS: ROLLBACK');

        // TEST 03 - Aborted SQL transaction
        await assert.rejects(
            transaction.run(async (client) => {
                await client.query(`
          INSERT INTO pg_temp.ecobike_transaction_probe
          VALUES (3, 300)
        `);

                // Simulate a swallowed SQL error.
                await assert.rejects(
                    client.query('SELECT 1 / 0'),
                );
            }),
            /Transaction was not committed/,
        );

        const aborted = await database.query(`
      SELECT COUNT(*)::int AS total
      FROM pg_temp.ecobike_transaction_probe
      WHERE id = 3
    `);

        assert.equal(aborted.rows[0].total, 0);

        console.log('PASS: ABORTED TRANSACTION');

        // TEST 04 - Connection reuse
        const health = await database.query(`
      SELECT 1 AS connected
    `);

        assert.equal(health.rows[0].connected, 1);

        console.log('PASS: CONNECTION REUSE');

    } finally {
        await app.close();
    }
});
