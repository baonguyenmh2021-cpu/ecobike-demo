require('reflect-metadata');

const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
    PaginationQueryDto,
    CatalogPaginationQueryDto,
} = require(
    '../dist/common/dto/pagination.dto.js'
);

const {
    createValidationPipe,
} = require(
    '../dist/common/pipes/create-validation-pipe.js'
);

const {
    getOffset,
    parseTotalItems,
    buildPaginationMeta,
    buildPaginatedResponse,
} = require(
    '../dist/common/utils/pagination.util.js'
);

async function validate(
    data,
    dto = PaginationQueryDto,
) {
    const pipe = createValidationPipe();

    return pipe.transform(data, {
        type: 'query',
        metatype: dto,
    });
}

// TEST 01
test('Default management pagination', async () => {
    const result = await validate({});

    assert.equal(result.page, 1);
    assert.equal(result.limit, 20);
});

// TEST 02
test('Default catalog pagination', async () => {
    const result = await validate(
        {},
        CatalogPaginationQueryDto,
    );

    assert.equal(result.page, 1);
    assert.equal(result.limit, 12);
});

// TEST 03
test('Convert valid query strings', async () => {
    const result = await validate({
        page: '2',
        limit: '12',
    });

    assert.equal(result.page, 2);
    assert.equal(result.limit, 12);
});

// Invalid query parameters
const invalidCases = [
    ['zero page', { page: '0' }],
    ['negative page', { page: '-1' }],
    ['excessive page', { page: '100001' }],
    ['decimal page', { page: '1.5' }],
    ['invalid text', { page: 'abc' }],
    ['scientific notation', { page: '1e2' }],
    ['empty page', { page: '' }],
    ['null page', { page: null }],
    ['repeated page', { page: ['1', '2'] }],
    ['zero limit', { limit: '0' }],
    ['excessive limit', { limit: '101' }],
    ['unexpected field', { isAdmin: true }],
];

for (const [name, data] of invalidCases) {
    test(`Reject ${name}`, async () => {
        await assert.rejects(
            validate(data),
            (error) => {
                assert.equal(error.getStatus(), 400);
                return true;
            },
        );
    });
}

test('Calculate first page offset', () => {
    assert.equal(
        getOffset({ page: 1, limit: 12 }),
        0,
    );
});

test('Calculate second page offset', () => {
    assert.equal(
        getOffset({ page: 2, limit: 12 }),
        12,
    );
});

test('Calculate sixth page offset', () => {
    assert.equal(
        getOffset({ page: 6, limit: 12 }),
        60,
    );
});

test('Reject invalid utility parameters', () => {
    assert.throws(
        () => getOffset({ page: 0, limit: 12 }),
        (error) => error.getStatus() === 400,
    );
});

test('First page metadata', () => {
    assert.deepEqual(
        buildPaginationMeta(
            { page: 1, limit: 12 },
            '69',
        ),
        {
            page: 1,
            limit: 12,
            totalItems: 69,
            totalPages: 6,
            hasNext: true,
            hasPrevious: false,
        },
    );
});

test('Last page metadata', () => {
    const result = buildPaginationMeta(
        { page: 6, limit: 12 },
        69,
    );

    assert.equal(result.totalPages, 6);
    assert.equal(result.hasNext, false);
    assert.equal(result.hasPrevious, true);
});

test('Page beyond available data', () => {
    const result = buildPaginatedResponse(
        [],
        { page: 7, limit: 12 },
        69,
    );

    assert.deepEqual(result.items, []);
    assert.equal(result.meta.totalPages, 6);
    assert.equal(result.meta.hasNext, false);
    assert.equal(result.meta.hasPrevious, true);
});

test('Empty dataset', () => {
    const result = buildPaginatedResponse(
        [],
        { page: 1, limit: 12 },
        0,
    );

    assert.deepEqual(result.items, []);
    assert.equal(result.meta.totalPages, 0);
    assert.equal(result.meta.hasNext, false);
    assert.equal(result.meta.hasPrevious, false);
});

test('Empty dataset on later page', () => {
    const result = buildPaginationMeta(
        { page: 2, limit: 12 },
        0,
    );

    assert.equal(result.hasPrevious, false);
});

test('Parse PostgreSQL count string', () => {
    assert.equal(parseTotalItems('69'), 69);
});

test('Reject unsafe integer count', () => {
    assert.throws(
        () => parseTotalItems('9007199254740992'),
    );
});

test('Reject invalid database count', () => {
    assert.throws(() => parseTotalItems('abc'));
    assert.throws(() => parseTotalItems(-1));
});