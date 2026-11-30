import type {
    INestApplication,
} from '@nestjs/common';

import { HttpAdapterHost } from '@nestjs/core';

import { createValidationPipe } from
    '../pipes/create-validation-pipe';

import { GlobalExceptionFilter } from
    '../filters/global-exception.filter';

import { createRequestLoggingMiddleware } from
    '../middleware/request-logging.middleware';

export function configureHttpApp(
    app: INestApplication,
): void {
    app.setGlobalPrefix('api');

    const origins = (process.env.FRONTEND_ORIGINS ?? '')
        .split(',').map((origin) => origin.trim()).filter(Boolean);
    if (origins.length) {
        for (const origin of origins) {
            const url = new URL(origin);
            if (url.origin !== origin ||
                (process.env.NODE_ENV === 'production' && url.protocol !== 'https:')) {
                throw new Error('Invalid FRONTEND_ORIGINS');
            }
        }
        app.enableCors({
            origin: origins,
            credentials: true,
            methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
            allowedHeaders: ['Accept', 'Content-Type', 'X-CSRF-Token', 'Idempotency-Key'],
        });
    }

    app.use(
        createRequestLoggingMiddleware(),
    );

    app.useGlobalPipes(
        createValidationPipe(),
    );

    app.useGlobalFilters(
        new GlobalExceptionFilter(
            app.get(HttpAdapterHost),
        ),
    );
}
