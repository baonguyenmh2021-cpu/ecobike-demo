import {
    HttpException,
    HttpStatus,
} from '@nestjs/common';

import { ErrorCode } from '../enums/error-code.enum';

const BUSINESS_ERRORS = {
    [ErrorCode.WARRANTY_POLICY_VERSION_EXISTS]: {status: HttpStatus.CONFLICT, message: 'Mã phiên bản bảo hành đã tồn tại; cần đề xuất mã mới.'},
    [ErrorCode.PURCHASE_BUDGET_MISSING]: {status: HttpStatus.UNPROCESSABLE_ENTITY, message: 'Chưa cấu hình ngân sách nhập hàng cho tháng này.'},
    [ErrorCode.PURCHASE_BUDGET_INVALID]: {status: HttpStatus.UNPROCESSABLE_ENTITY, message: 'Ngân sách nhập hàng không hợp lệ.'},
    [ErrorCode.PURCHASE_BUDGET_EXCEEDED]: {status: HttpStatus.CONFLICT, message: 'Giá trị đơn vượt ngân sách nhập hàng còn lại.'},
    [ErrorCode.PURCHASE_BUDGET_BELOW_COMMITTED]: {status: HttpStatus.CONFLICT, message: 'Không thể giảm ngân sách dưới số tiền đã cam kết.'},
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
