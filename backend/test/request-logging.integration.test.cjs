const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');

const assert = require('node:assert/strict');

const { test } = require('node:test');

const {
  setTimeout: sleep,
} = require('node:timers/promises');

const {
  Module,
  Controller,
  Get,
  Post,
} = require('@nestjs/common');

const {
  NestFactory,
} = require('@nestjs/core');

const {
  configureHttpApp,
} = require(
  '../dist/common/bootstrap/configure-http-app.js'
);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SECRET = 'ECOBIKE_SECRET_TEST_VALUE';

// Test-only controller.
class LoggingProbeController {
  success() {
    return { status: 'OK' };
  }

  failure() {
    throw new Error(SECRET);
  }
}

Controller('logging-probe')(
  LoggingProbeController,
);

Post('success')(
  LoggingProbeController.prototype,
  'success',
  Object.getOwnPropertyDescriptor(
    LoggingProbeController.prototype,
    'success',
  ),
);

Get('failure')(
  LoggingProbeController.prototype,
  'failure',
  Object.getOwnPropertyDescriptor(
    LoggingProbeController.prototype,
    'failure',
  ),
);

class LoggingProbeModule {}

Module({
  controllers: [LoggingProbeController],
})(LoggingProbeModule);

test(
  'Request logging integration',
  async (t) => {
    const logs = [];

    const logger = {
      log: (...args) => logs.push(args),
      error: (...args) => logs.push(args),
      warn: (...args) => logs.push(args),
      debug: (...args) => logs.push(args),
      verbose: (...args) => logs.push(args),
      fatal: (...args) => logs.push(args),
    };

    const app = await NestFactory.create(
      LoggingProbeModule,
      { logger },
    );

    try {
      configureHttpApp(app);

      await listenHttp(app);

      const baseUrl = await app.getUrl();

      let firstRequestId;
      let failedRequestId;

      function getEvents(event, requestId) {
        return logs.flatMap(([message]) => {
          try {
            const data = JSON.parse(message);

            return (
              data.event === event &&
              data.requestId === requestId
            )
              ? [data]
              : [];
          } catch {
            return [];
          }
        });
      }

      async function waitForEvent(
        event,
        requestId,
      ) {
        for (let i = 0; i < 50; i++) {
          const events = getEvents(
            event,
            requestId,
          );

          if (events.length > 0) {
            return events[0];
          }

          await sleep(20);
        }

        throw new Error(
          'Expected log event was not found',
        );
      }

      // TEST 01
      await t.test(
        'Generate server-side request ID',
        async () => {
          const response = await fetch(
            `${baseUrl}/api/logging-probe/success?q=${SECRET}`,
            {
              method: 'POST',

              headers: {
                'Content-Type': 'application/json',
                'X-Request-ID': SECRET,
                Authorization: `Bearer ${SECRET}`,
                Cookie: `session=${SECRET}`,
              },

              body: JSON.stringify({
                password: SECRET,
                otp: SECRET,
              }),

              signal: AbortSignal.timeout(5000),
            },
          );

          assert.equal(response.status, 201);

          firstRequestId = response.headers.get(
            'x-request-id',
          );

          assert.match(
            firstRequestId,
            UUID_PATTERN,
          );

          assert.notEqual(
            firstRequestId,
            SECRET,
          );

          await response.json();

          const entry = await waitForEvent(
            'http.request',
            firstRequestId,
          );

          assert.equal(entry.method, 'POST');
          assert.equal(entry.statusCode, 201);
          assert.equal(entry.outcome, 'completed');

          assert.ok(
            entry.durationMs >= 0,
          );
        },
      );

      // TEST 02
      await t.test(
        'Correlate request ID with error response',
        async () => {
          const response = await fetch(
            `${baseUrl}/api/logging-probe/failure`,
            {
              signal: AbortSignal.timeout(5000),
            },
          );

          assert.equal(response.status, 500);

          const body = await response.json();

          failedRequestId =
            response.headers.get('x-request-id');

          assert.match(
            failedRequestId,
            UUID_PATTERN,
          );

          assert.equal(
            body.requestId,
            failedRequestId,
          );

          assert.equal(
            body.code,
            'INTERNAL_ERROR',
          );

          assert.ok(
            !JSON.stringify(body).includes(SECRET),
          );

          const requestEvent = await waitForEvent(
            'http.request',
            failedRequestId,
          );

          const errorEvent = await waitForEvent(
            'http.error',
            failedRequestId,
          );

          assert.equal(
            requestEvent.statusCode,
            500,
          );

          assert.equal(
            errorEvent.code,
            'INTERNAL_ERROR',
          );
        },
      );

      // TEST 03
      await t.test(
        'Unique IDs and one access log per request',
        () => {
          assert.notEqual(
            firstRequestId,
            failedRequestId,
          );

          assert.equal(
            getEvents(
              'http.request',
              firstRequestId,
            ).length,
            1,
          );

          assert.equal(
            getEvents(
              'http.request',
              failedRequestId,
            ).length,
            1,
          );
        },
      );

      // TEST 04
      await t.test(
        'Never expose test secrets in logs',
        () => {
          assert.ok(
            !JSON.stringify(logs).includes(
              SECRET,
            ),
          );
        },
      );
    } finally {
      await app.close();
    }
  },
);