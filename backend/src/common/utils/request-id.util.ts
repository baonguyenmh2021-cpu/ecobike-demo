import { randomUUID } from 'node:crypto';

import type { ServerResponse } from 'node:http';

const requestIds = new WeakMap<
    ServerResponse,
    string
>();

export function ensureRequestId(
    response: ServerResponse,
): string {
    const existing = requestIds.get(response);

    if (existing) {
        return existing;
    }

    const requestId = randomUUID();

    requestIds.set(response, requestId);

    if (!response.headersSent) {
        response.setHeader(
            'X-Request-ID',
            requestId,
        );
    }

    return requestId;
}