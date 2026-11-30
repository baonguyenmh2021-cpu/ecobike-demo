require('reflect-metadata');

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
    TransactionService,
    TransactionCommitUnknownError,
} = require('../dist/database/transaction.service.js');

function createFixture(failures = {}) {
    const queries = [];
    const releases = [];

    const client = {
        async query(sql) {
            queries.push(sql);

            if (failures[sql]) {
                throw failures[sql];
            }

            return {
                command: sql,
            };
        },

        release(discard) {
            releases.push(discard);
        },
    };

    const database = {
        async acquireClient() {
            if (failures.ACQUIRE) {
                throw failures.ACQUIRE;
            }

            return client;
        },
    };

    return {
        transaction: new TransactionService(database),
        queries,
        releases,
    };
}

// TEST 01 - Connection acquisition failure
test('Propagate connection acquisition failure', async () => {
    const original = new Error('Connection unavailable');

    const fixture = createFixture({
        ACQUIRE: original,
    });

    await assert.rejects(
        fixture.transaction.run(async () => {
            assert.fail('Work must not execute');
        }),
        (error) => error === original,
    );

    assert.deepEqual(fixture.queries, []);
    assert.deepEqual(fixture.releases, []);
});

// TEST 02 - BEGIN failure
test('Discard connection when BEGIN fails', async () => {
    const original = new Error('BEGIN failed');

    const fixture = createFixture({
        BEGIN: original,
    });

    await assert.rejects(
        fixture.transaction.run(async () => {
            assert.fail('Work must not execute');
        }),
        (error) => error === original,
    );

    assert.deepEqual(fixture.queries, ['BEGIN']);
    assert.deepEqual(fixture.releases, [true]);
});

// TEST 03 - ROLLBACK failure
test('Discard connection when rollback fails', async () => {
    const original = new Error('Business operation failed');

    const fixture = createFixture({
        ROLLBACK: new Error('Connection lost'),
    });

    await assert.rejects(
        fixture.transaction.run(async () => {
            throw original;
        }),
        (error) => error === original,
    );

    assert.deepEqual(
        fixture.queries,
        ['BEGIN', 'ROLLBACK'],
    );

    assert.deepEqual(fixture.releases, [true]);
});

// TEST 04 - Unknown COMMIT outcome
test('Never blindly retry an uncertain commit', async () => {
    const original = new Error('Connection lost during COMMIT');

    const fixture = createFixture({
        COMMIT: original,
    });

    let executions = 0;

    await assert.rejects(
        fixture.transaction.run(async (client) => {
            executions++;

            await client.query('BUSINESS_SQL');

            return { success: true };
        }),
        (error) => {
            assert.ok(
                error instanceof TransactionCommitUnknownError,
            );

            assert.equal(error.cause, original);

            return true;
        },
    );

    assert.equal(executions, 1);

    assert.deepEqual(
        fixture.queries,
        ['BEGIN', 'BUSINESS_SQL', 'COMMIT'],
    );

    assert.deepEqual(fixture.releases, [true]);
});