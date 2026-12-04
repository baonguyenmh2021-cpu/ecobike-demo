const {listenHttp}=require('./helpers/listen-http.cjs');
require('reflect-metadata');

const assert = require('node:assert/strict');

const { test } = require('node:test');

const {
    configureHttpApp,
} = require(
    '../dist/common/bootstrap/configure-http-app.js'
);

const {
    Module,
    Controller,
    Get,
    Post,
    Body,
    Param,
    HttpException,
} = require('@nestjs/common');

const {
    NestFactory,
    HttpAdapterHost,
} = require('@nestjs/core');

const {
    IsString,
    IsNotEmpty,
} = require('class-validator');

const {
    ErrorCode,
} = require(
    '../dist/common/enums/error-code.enum.js'
);

const {
    BusinessException,
} = require(
    '../dist/common/exceptions/business.exception.js'
);

const {
    GlobalExceptionFilter,
} = require(
    '../dist/common/filters/global-exception.filter.js'
);

const {
    createValidationPipe,
} = require(
    '../dist/common/pipes/create-validation-pipe.js'
);

const {
    TransactionCommitUnknownError,
} = require(
    '../dist/database/transaction.service.js'
);

// Test DTO
class ProbeDto { }

IsString()(ProbeDto.prototype, 'name');

IsNotEmpty()(ProbeDto.prototype, 'name');

// Test-only controller
class ProbeController {
    create(dto) {
        return {
            name: dto.name,
        };
    }

    failure(kind) {
        switch (kind) {
            case 'stock':
                throw new BusinessException(
                    ErrorCode.INSUFFICIENT_STOCK,
                );

            case 'state':
                throw new BusinessException(
                    ErrorCode.INVALID_STATE,
                );

            case 'version':
                throw new BusinessException(
                    ErrorCode.VERSION_CONFLICT,
                );

            case 'commit':
                throw new TransactionCommitUnknownError(
                    new Error('SECRET_TEST_VALUE'),
                );

            case 'internal':
                throw new Error('SECRET_TEST_VALUE');

            default:
                throw new HttpException(
                    'SECRET_TEST_VALUE',
                    Number(kind),
                );
        }
    }
}

Controller('probe')(ProbeController);

Post()(ProbeController.prototype, 'create',
    Object.getOwnPropertyDescriptor(
        ProbeController.prototype,
        'create',
    ),
);

Body()(ProbeController.prototype, 'create', 0);

Reflect.defineMetadata(
    'design:paramtypes',
    [ProbeDto],
    ProbeController.prototype,
    'create',
);

Get('failure/:kind')(
    ProbeController.prototype,
    'failure',
    Object.getOwnPropertyDescriptor(
        ProbeController.prototype,
        'failure',
    ),
);

Param('kind')(
    ProbeController.prototype,
    'failure',
    0,
);

// Test-only module
class ProbeModule { }

Module({
    controllers: [ProbeController],
})(ProbeModule);

test('HTTP Error Contract integration', async (t) => {
    const app = await NestFactory.create(
        ProbeModule,
        { logger: false },
    );

    try {
        configureHttpApp(app);

        // Use a free local port.
        await listenHttp(app);

        const base = await app.getUrl();

        async function request(path, options = {}) {
            return fetch(`${base}/api${path}`, {
                ...options,
                signal: AbortSignal.timeout(5000),
            });
        }

        async function expectError(
            path,
            expectedStatus,
            expectedCode,
            options,
        ) {
            const response = await request(path, options);

            assert.equal(
                response.status,
                expectedStatus,
            );

            const body = await response.json();

            assert.equal(
                body.statusCode,
                expectedStatus,
            );

            assert.equal(
                body.code,
                expectedCode,
            );

            assert.equal(
                typeof body.message,
                'string',
            );

            assert.ok(
                Number.isFinite(Date.parse(body.timestamp)),
            );

            assert.deepEqual(
                Object.keys(body).sort(),
                [
                    'statusCode',
                    'code',
                    'message',
                    'timestamp',
                    'requestId',
                ].sort(),
            );

            assert.match(
                body.requestId,
                /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
            );

            assert.equal(
                body.requestId,
                response.headers.get('x-request-id'),
            );

            assert.ok(
                !JSON.stringify(body).includes(
                    'SECRET_TEST_VALUE',
                ),
            );
        }

        await t.test('Accept valid HTTP DTO', async () => {
            const response = await request('/probe', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name: 'EcoBike',
                }),
            });

            assert.equal(response.status, 201);

            assert.deepEqual(
                await response.json(),
                { name: 'EcoBike' },
            );
        });

        await t.test('Reject invalid HTTP DTO', async () => {
            await expectError(
                '/probe',
                400,
                'BAD_REQUEST',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        name: 123,
                        isAdmin: true,
                    }),
                },
            );
        });

        const cases = [
            ['400', 400, 'BAD_REQUEST'],
            ['401', 401, 'UNAUTHORIZED'],
            ['403', 403, 'FORBIDDEN'],
            ['404', 404, 'NOT_FOUND'],
            ['409', 409, 'CONFLICT'],
            ['422', 422, 'UNPROCESSABLE_ENTITY'],
            ['429', 429, 'TOO_MANY_REQUESTS'],
            ['503', 503, 'SERVICE_UNAVAILABLE'],
            ['stock', 409, 'INSUFFICIENT_STOCK'],
            ['state', 409, 'INVALID_STATE'],
            ['version', 409, 'VERSION_CONFLICT'],
            ['internal', 500, 'INTERNAL_ERROR'],
            ['commit', 500, 'TRANSACTION_COMMIT_UNKNOWN'],
        ];

        for (const [kind, status, code] of cases) {
            await t.test(
                `Handle ${code}`,
                async () => {
                    await expectError(
                        `/probe/failure/${kind}`,
                        status,
                        code,
                    );
                },
            );
        }

        await t.test('Handle unknown route', async () => {
            await expectError(
                '/unknown-route',
                404,
                'NOT_FOUND',
            );
        });

    } finally {
        await app.close();
    }
});