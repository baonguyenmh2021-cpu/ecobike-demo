import { Logger } from '@nestjs/common';

import type {
    IncomingMessage,
    ServerResponse,
} from 'node:http';

import { performance } from 'node:perf_hooks';

import { ensureRequestId } from
    '../utils/request-id.util';

const ALLOWED_METHODS = new Set([
    'GET',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
    'HEAD',
    'OPTIONS',
]);

export function createRequestLoggingMiddleware() {
    const logger = new Logger('HttpRequest');

    return (
        request: IncomingMessage,
        response: ServerResponse,
        next: () => void,
    ): void => {
        const requestId = ensureRequestId(response);

        const startedAt = performance.now();

        const method = request.method ?? '';

        let logged = false;

        function writeLog(completed: boolean): void {
            if (logged) {
                return;
            }

            logged = true;

            const entry = {
                event: 'http.request',

                requestId,

                method: ALLOWED_METHODS.has(method)
                    ? method
                    : 'OTHER',

                statusCode: completed
                    ? response.statusCode
                    : null,

                durationMs: Math.round(
                    performance.now() - startedAt,
                ),

                outcome: completed
                    ? 'completed'
                    : 'aborted',
            };

            logger.log(JSON.stringify(entry));
        }

        response.once('finish', () => {
            writeLog(true);
        });

        response.once('close', () => {
            writeLog(response.writableFinished);
        });

        next();
    };
}