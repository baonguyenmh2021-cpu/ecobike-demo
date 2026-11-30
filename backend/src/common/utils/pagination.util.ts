import { BadRequestException } from '@nestjs/common';

import type {
    PaginationParams,
    PaginationMeta,
    PaginatedResponse,
} from '../interfaces/pagination.interface';

function validatePagination(
    params: PaginationParams,
): void {
    const { page, limit } = params;

    if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 100000
    ) {
        throw new BadRequestException(
            'Invalid page',
        );
    }

    if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 100
    ) {
        throw new BadRequestException(
            'Invalid limit',
        );
    }
}

export function getOffset(
    params: PaginationParams,
): number {
    validatePagination(params);

    return (params.page - 1) * params.limit;
}

export function parseTotalItems(
    value: string | number,
): number {
    if (
        typeof value === 'string' &&
        !/^[0-9]+$/.test(value)
    ) {
        throw new Error(
            'Invalid totalItems from database',
        );
    }

    const total = Number(value);

    if (
        !Number.isSafeInteger(total) ||
        total < 0
    ) {
        throw new Error(
            'Invalid totalItems from database',
        );
    }

    return total;
}

export function buildPaginationMeta(
    params: PaginationParams,
    total: string | number,
): PaginationMeta {
    validatePagination(params);

    const { page, limit } = params;

    const totalItems = parseTotalItems(total);

    const totalPages = Math.ceil(
        totalItems / limit,
    );

    return {
        page,

        limit,

        totalItems,

        totalPages,

        hasNext: page < totalPages,

        hasPrevious: page > 1 && totalItems > 0,
    };
}

export function buildPaginatedResponse<T>(
    items: T[],
    params: PaginationParams,
    total: string | number,
): PaginatedResponse<T> {
    return {
        items,

        meta: buildPaginationMeta(
            params,
            total,
        ),
    };
}