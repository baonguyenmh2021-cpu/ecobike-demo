import {
    HttpException,
    HttpStatus,
} from '@nestjs/common';

import { ErrorCode } from '../enums/error-code.enum';

const BUSINESS_ERRORS = {
    [ErrorCode.INSUFFICIENT_STOCK]: {
        status: HttpStatus.CONFLICT,
        message: 'Số lượng tồn kho khả dụng không đủ.',
    },

    [ErrorCode.INVALID_STATE]: {
        status: HttpStatus.CONFLICT,
        message: 'Trạng thái hiện tại không cho phép thao tác.',
    },

    [ErrorCode.VERSION_CONFLICT]: {
        status: HttpStatus.CONFLICT,
        message: 'Dữ liệu đã thay đổi. Vui lòng tải lại.',
    },
} as const;

export type BusinessErrorCode =
    keyof typeof BUSINESS_ERRORS;

export class BusinessException extends HttpException {
    constructor(
        public readonly code: BusinessErrorCode,
    ) {
        const definition = BUSINESS_ERRORS[code];

        super(
            definition.message,
            definition.status,
        );
    }
}