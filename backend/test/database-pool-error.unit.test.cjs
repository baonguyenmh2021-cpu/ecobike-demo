require('reflect-metadata');

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { Pool } = require('pg');

const {
  DatabaseService,
} = require('../dist/database/database.service.js');

const databaseConfigModule = require('../dist/config/database.config.js');
const databaseConfig = databaseConfigModule.default;

class FakePgClient extends EventEmitter {
  constructor() {
    super();
    this._queryable = true;
    this._ending = false;
    this.endCalls = 0;
  }

  connect(callback) {
    process.nextTick(() => callback(null));
  }

  end(callback) {
    this._ending = true;
    this._queryable = false;
    this.endCalls += 1;
    if (typeof callback === 'function') {
      process.nextTick(() => callback());
    }
  }
}

function createServiceWithFakePool() {
  const pool = new Pool({
    Client: FakePgClient,
    max: 1,
    idleTimeoutMillis: 30000,
    maxLifetimeSeconds: 0,
  });

  const service = new DatabaseService({
    host: '127.0.0.1',
    port: 5432,
    database: 'ecobike_test_unit',
    user: 'postgres',
    password: 'super-secret-unit-password',
    max: 1,
  });

  // Preserve DatabaseService's pool error handler while swapping in the fake-client pool.
  const errorListeners = service.pool.listeners('error');
  for (const listener of errorListeners) {
    pool.on('error', listener);
  }
  service.pool.end().catch(() => {});
  service.pool = pool;

  const loggedErrors = [];
  service.logger = {
    log() {},
    warn() {},
    error(message) {
      loggedErrors.push(String(message));
    },
  };

  return { service, pool, loggedErrors };
}

test('pool error handler logs safe error code without leaking credentials', async () => {
  const { service, pool, loggedErrors } = createServiceWithFakePool();
  try {
    const idleClient = new FakePgClient();
    const secretError = Object.assign(
      new Error('connection string password=super-secret-unit-password failed'),
      { code: 'ECONNRESET' },
    );

    pool.emit('error', secretError, idleClient);

    assert.deepEqual(loggedErrors, [
      'Unexpected PostgreSQL pool error (code=ECONNRESET)',
    ]);
    assert.equal(
      loggedErrors.some((line) => line.includes('super-secret-unit-password')),
      false,
    );
  } finally {
    await service.onModuleDestroy();
  }
});

test('acquireClient catches checked-out ECONNRESET and discards broken client on release(false)', async () => {
  const { service, pool, loggedErrors } = createServiceWithFakePool();
  try {
    const client = await service.acquireClient();
    assert.equal(pool.totalCount, 1);
    assert.equal(pool.idleCount, 0);

    const socketReset = Object.assign(new Error('read ECONNRESET'), {
      code: 'ECONNRESET',
    });

    client._queryable = false;
    client.emit('error', socketReset);

    assert.deepEqual(loggedErrors, [
      'Unexpected PostgreSQL client error (code=ECONNRESET)',
    ]);

    // Caller passes false, yet dead client must still be discarded from pool.
    client.release(false);
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(client.endCalls, 1);
    assert.equal(pool.totalCount, 0);
    assert.equal(pool.idleCount, 0);
    assert.equal(client.listenerCount('error'), 1);
  } finally {
    await service.onModuleDestroy();
  }
});

test('acquireClient does not accumulate listeners across repeated checkouts and keeps double-release guard', async () => {
  const { service, pool, loggedErrors } = createServiceWithFakePool();
  try {
    let seenClient = null;

    for (let i = 0; i < 5; i += 1) {
      const client = await service.acquireClient();
      if (!seenClient) {
        seenClient = client;
      }
      assert.equal(client, seenClient);
      assert.equal(client.listenerCount('error'), 1);
      client.release();
      assert.equal(pool.idleCount, 1);
      // Only pg-pool's idleListener should remain on idle client.
      assert.equal(client.listenerCount('error'), 1);
    }

    // Idle error still reaches pool error handler cleanly.
    seenClient.emit(
      'error',
      Object.assign(new Error('idle ECONNRESET'), { code: 'ECONNRESET' }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(pool.totalCount, 0);
    assert.deepEqual(loggedErrors, [
      'Unexpected PostgreSQL pool error (code=ECONNRESET)',
    ]);

    const nextClient = await service.acquireClient();
    nextClient.release();
    assert.throws(
      () => nextClient.release(),
      /already been released to the pool/,
    );
  } finally {
    await service.onModuleDestroy();
  }
});

test('databaseConfig sets TCP keepalive and connection max lifetime for cloud TLS resilience', () => {
  const previousEnv = {
    DB_PASSWORD: process.env.DB_PASSWORD,
    DB_SSL: process.env.DB_SSL,
    DB_POOL_MAX: process.env.DB_POOL_MAX,
  };

  process.env.DB_PASSWORD = 'test-only-placeholder';
  process.env.DB_SSL = 'true';
  process.env.DB_POOL_MAX = '5';

  try {
    const config = databaseConfig();
    assert.deepEqual(config.ssl, { rejectUnauthorized: true });
    assert.equal(config.max, 5);
    assert.equal(config.keepAlive, true);
    assert.equal(config.keepAliveInitialDelayMillis, 10000);
    assert.equal(config.maxLifetimeSeconds, 1800);
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
});
