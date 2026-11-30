export interface PaginationParams {
    page: number;
    limit: number;
}

export interface PaginationMeta {
    page: number;

    limit: number;

    totalItems: number;

    totalPages: number;

    hasNext: boolean;

    hasPrevious: boolean;
}

export interface PaginatedResponse<T> {
    items: T[];

    meta: PaginationMeta;
}