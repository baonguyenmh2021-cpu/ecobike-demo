import {
    HttpException,
    HttpStatus,
} from '@nestjs/common';

import { ErrorCode } from '../enums/error-code.enum';

const BUSINESS_ERRORS = {
    [ErrorCode.COUNT_CLASSIFICATION_REQUIRED]: {status: HttpStatus.CONFLICT, message: 'Cần kiểm đếm và ghi rõ lượng giữ, cách ly trước khi áp dụng.'},
    [ErrorCode.COUNT_PROTECTED_STOCK]: {status: HttpStatus.CONFLICT, message: 'Hàng giữ, đã xuất hoặc cách ly còn chênh lệch; cần đối soát trước.'},
    [ErrorCode.COUNT_QC_REQUIRED]: {status: HttpStatus.CONFLICT, message: 'Hàng thừa chưa có bằng chứng QC đạt.'},
    [ErrorCode.COUNT_COST_REQUIRED]: {status: HttpStatus.CONFLICT, message: 'Chưa có căn cứ giá vốn hợp lệ; không thể áp dụng kiểm kê.'},
    [ErrorCode.COUNT_ORIGIN_REQUIRED]: {status: HttpStatus.CONFLICT, message: 'Chưa xác minh được nguồn gốc hàng thừa.'},
    [ErrorCode.COUNT_USE_UC27]: {status: HttpStatus.CONFLICT, message: 'Hàng nhập bị bỏ sót phải xử lý qua nhận hàng UC27, không ghi trùng bằng kiểm kê.'},
    [ErrorCode.COUNT_LOSS_PROOF_REQUIRED]: {status: HttpStatus.CONFLICT, message: 'Cần bằng chứng xác nhận thất thoát xe trước khi chuyển LOST.'},
    [ErrorCode.COUNT_RECOVERY_PROOF_REQUIRED]: {status: HttpStatus.CONFLICT, message: 'Xe tìm lại cần hồ sơ thất thoát gốc và xác minh đúng serial cũ.'},
    [ErrorCode.COUNT_LEDGER_MISMATCH]: {status: HttpStatus.CONFLICT, message: 'Sổ biến động và tồn kho không khớp; cần đối soát trước khi điều chỉnh.'},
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
