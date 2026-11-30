require('reflect-metadata');

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module.js');
const { DatabaseService } = require('../dist/database/database.service.js');
const { NotificationDeliveryService } = require('../dist/modules/notifications/notification-delivery.service.js');

if (!/^ecobike_test_codex_[a-z0-9_]+$/.test(process.env.DB_NAME ?? '') ||
  !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST ?? '127.0.0.1')) {
  throw new Error('Notification integration test requires a local ecobike_test_codex_* database');
}

test('email outbox records success, retry and terminal failure', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const db = app.get(DatabaseService);
  const key = `test:notification:${randomUUID()}`;
  const sent = [];
  const smtp = { send: async (mail) => { sent.push(mail); } };
  const delivery = new NotificationDeliveryService(db, smtp);
  try {
    await db.query(`INSERT INTO notifications(recipient,channel,title,status,event_key,body)
      VALUES ($1,'EMAIL',$2,'PENDING',$3,$4)`,
    ['person@example.test', 'Password changed', key, 'A password was changed.']);
    assert.equal(await delivery.processOne(key), true);
    let row = (await db.query('SELECT status,attempts,sent_at,last_error FROM notifications WHERE event_key=$1', [key])).rows[0];
    assert.equal(row.status, 'SENT');
    assert.equal(row.attempts, 1);
    assert.ok(row.sent_at);
    assert.equal(row.last_error, null);
    assert.deepEqual(sent, [{ to: 'person@example.test', subject: 'Password changed', text: 'A password was changed.' }]);
    assert.equal(await delivery.processOne(key), false);

    const retryKey = `test:notification:${randomUUID()}`;
    await db.query(`INSERT INTO notifications(recipient,channel,title,status,event_key,body)
      VALUES ($1,'EMAIL',$2,'PENDING',$3,$4)`,
    ['person@example.test', 'Retry', retryKey, 'Retry body']);
    const failing = new NotificationDeliveryService(db, { send: async () => { throw new Error('secret SMTP detail'); } });
    assert.equal(await failing.processOne(retryKey), true);
    row = (await db.query('SELECT status,attempts,next_retry_at,last_error FROM notifications WHERE event_key=$1', [retryKey])).rows[0];
    assert.equal(row.status, 'RETRY');
    assert.equal(row.attempts, 1);
    assert.ok(row.next_retry_at > new Date());
    assert.equal(row.last_error, 'DELIVERY_FAILED');
    assert.equal(await failing.processOne(retryKey), false);
    await db.query('UPDATE notifications SET next_retry_at=now()-interval \'1 second\',attempts=4 WHERE event_key=$1', [retryKey]);
    assert.equal(await failing.processOne(retryKey), true);
    row = (await db.query('SELECT status,attempts,next_retry_at,last_error FROM notifications WHERE event_key=$1', [retryKey])).rows[0];
    assert.equal(row.status, 'FAILED');
    assert.equal(row.attempts, 5);
    assert.equal(row.next_retry_at, null);
    assert.equal(row.last_error, 'DELIVERY_FAILED');
  } finally { await app.close(); }
});

test('concurrent workers claim an email once', async () => {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const db = app.get(DatabaseService);
  const key = `test:notification:${randomUUID()}`;
  let entered;
  let release;
  const sending = new Promise((resolve) => { entered = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  let sends = 0;
  const smtp = { send: async () => { sends += 1; entered(); await gate; } };
  try {
    await db.query(`INSERT INTO notifications(recipient,channel,title,status,event_key,body)
      VALUES ($1,'EMAIL',$2,'PENDING',$3,$4)`,
    ['person@example.test', 'Concurrent', key, 'One message']);
    const first = new NotificationDeliveryService(db, smtp).processOne(key);
    await sending;
    assert.equal(await new NotificationDeliveryService(db, smtp).processOne(key), false);
    release();
    assert.equal(await first, true);
    assert.equal(sends, 1);
    assert.equal((await db.query('SELECT status,attempts FROM notifications WHERE event_key=$1', [key])).rows[0].status, 'SENT');
  } finally { release?.(); await app.close(); }
});
