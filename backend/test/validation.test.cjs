require('reflect-metadata');

const assert = require('node:assert/strict');

const { test } = require('node:test');

const {
    IsString,
    IsNotEmpty,
    IsInt,
    Min,
    Max,
} = require('class-validator');

const {
    createValidationPipe,
} = require('../dist/common/pipes/create-validation-pipe.js');

// DTO used only for testing.
class ValidationProbeDto { }

IsString()(ValidationProbeDto.prototype, 'name');

IsNotEmpty()(ValidationProbeDto.prototype, 'name');

IsInt()(ValidationProbeDto.prototype, 'quantity');

Min(1)(ValidationProbeDto.prototype, 'quantity');

Max(100)(ValidationProbeDto.prototype, 'quantity');

const metadata = {
    type: 'body',
    metatype: ValidationProbeDto,
};

async function validate(data) {
    const pipe = createValidationPipe();

    return pipe.transform(data, metadata);
}

async function expectBadRequest(data) {
    await assert.rejects(
        validate(data),
        (error) => {
            assert.equal(error.getStatus(), 400);

            return true;
        },
    );
}

// TEST 01 - Valid input
test('Accept valid DTO', async () => {
    const result = await validate({
        name: 'EcoBike',
        quantity: 2,
    });

    assert.ok(result instanceof ValidationProbeDto);

    assert.equal(result.name, 'EcoBike');

    assert.equal(result.quantity, 2);
});

// TEST 02 - Missing required field
test('Reject missing name', async () => {
    await expectBadRequest({
        quantity: 2,
    });
});

// TEST 03 - Empty field
test('Reject empty name', async () => {
    await expectBadRequest({
        name: '',
        quantity: 2,
    });
});

// TEST 04 - Wrong data type
test('Reject numeric string', async () => {
    await expectBadRequest({
        name: 'EcoBike',
        quantity: '2',
    });
});

// TEST 05 - Negative number
test('Reject negative quantity', async () => {
    await expectBadRequest({
        name: 'EcoBike',
        quantity: -5,
    });
});

// TEST 06 - Zero quantity
test('Reject zero quantity', async () => {
    await expectBadRequest({
        name: 'EcoBike',
        quantity: 0,
    });
});

// TEST 07 - Decimal quantity
test('Reject decimal quantity', async () => {
    await expectBadRequest({
        name: 'EcoBike',
        quantity: 1.5,
    });
});

// TEST 08 - Maximum limit
test('Reject excessive quantity', async () => {
    await expectBadRequest({
        name: 'EcoBike',
        quantity: 101,
    });
});

// TEST 09 - Unauthorized field
test('Reject unexpected isAdmin field', async () => {
    await expectBadRequest({
        name: 'EcoBike',
        quantity: 2,
        isAdmin: true,
    });
});

// TEST 10 - Boolean instead of number
test('Reject boolean quantity', async () => {
    await expectBadRequest({
        name: 'EcoBike',
        quantity: true,
    });
});