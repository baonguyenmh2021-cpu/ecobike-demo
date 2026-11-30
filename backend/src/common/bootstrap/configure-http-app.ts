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