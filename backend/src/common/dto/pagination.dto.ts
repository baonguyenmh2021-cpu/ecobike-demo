import { Transform } from 'class-transformer';

import {
    IsInt,
    Min,
    Max,
} from 'class-validator';

function parseInteger(value: unknown): unknown {
    if (
        typeof value === 'string' &&
        /^[0-9]+$/.test(value)
    ) {
        return Number(value);
    }

    return value;
}

export class PaginationQueryDto {
    @Transform(({ value }) => parseInteger(value))
    @IsInt()
    @Min(1)
    @Max(100000)
    page: number = 1;

    @Transform(({ value }) => parseInteger(value))
    @IsInt()
    @Min(1)
    @Max(100)
    limit: number = 20;
}

export class CatalogPaginationQueryDto
    extends PaginationQueryDto {
    override limit: number = 12;
}