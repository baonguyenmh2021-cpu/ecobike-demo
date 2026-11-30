import {
    ArgumentsHost,
    Catch,
    ExceptionFilter,
    HttpException,
    HttpStatus,
    Logger,
} from '@nestjs/common';

import type { ServerResponse } from 'node:http';

import { ensureRequestId } from
    '../utils/request-id.util';

import { HttpAdapterHost } from '@nestjs/core';

import { ErrorCode } from '../enums/error-code.enum';

import { ApiError } from '../interfaces/api-error.interface';

import { BusinessException } from
    '../exceptions/business.exception';

import { TransactionCommitUnknownError } from
    '../../database/transaction.service';

const HTTP_ERRORS: Partial<
    Record<number, {
        code: ErrorCode;
        message: string;
    }>
> = {
    400: {
        code: ErrorCode.BAD_REQUEST,
        message: 'Dữ liệu yêu cầu không hợp lệ.',
    },

    401: {
        code: ErrorCode.UNAUTHORIZED,
        message: 'Phiên xác thực không hợp lệ.',
    },

    403: {
        code: ErrorCode.FORBIDDEN,
        message: 'Bạn không có quyền thực hiện thao tác.',
    },

    404: {
        code: ErrorCode.NOT_FOUND,
        message: 'Không tìm thấy tài nguyên.',
    },

    409: {
        code: ErrorCode.CONFLICT,
        message: 'Phát sinh xung đột dữ liệu.',
    },

    422: {
        code: ErrorCode.UNPROCESSABLE_ENTITY,
        message: 'Không đáp ứng điều kiện nghiệp vụ.',
    },

    429: {
        code: ErrorCode.TOO_MANY_REQUESTS,
        message: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.',
    },

    503: {
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'Dịch vụ tạm thời không khả dụng.',
    },
};

@Catch()
export class GlobalExceptionFilter
    implements ExceptionFilter {
    private readonly logger = new Logger(
        GlobalExceptionFilter.name,
    );

    constructor(
        private readonly httpAdapterHost: HttpAdapterHost,
    ) { }

    catch(
        exception: unknown,
        host: ArgumentsHost,
    ): void {
        const { httpAdapter } = this.httpAdapterHost;

        const response = host
            .switchToHttp()
            .getResponse<ServerResponse>();

        const requestId = ensureRequestId(response);

        const error: ApiError = {
            ...this.normalize(exception),
            requestId,
        };

        if (error.statusCode >= 500) {
            this.logger.error(
                JSON.stringify({
                    event: 'http.error',
                    requestId,
                    statusCode: error.statusCode,
                    code: error.code,
                }),
            );
        }

        if (httpAdapter.isHeadersSent(response)) {
            httpAdapter.end(response);
            return;
        }

        httpAdapter.reply(
            response,
            error,
            error.statusCode,
        );
    }

    private normalize(
        exception: unknown,
    ): Omit<ApiError, 'requestId'> {
        const timestamp = new Date().toISOString();

        // Business errors with approved public messages.
        if (exception instanceof BusinessException) {
            return {
                statusCode: exception.getStatus(),
                code: exception.code,
                message: exception.message,
                timestamp,
            };
        }

        // Commit result cannot be confirmed.
        if (
            exception instanceof TransactionCommitUnknownError
        ) {
            return {
                statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
                code: ErrorCode.TRANSACTION_COMMIT_UNKNOWN,
                message:
                    'Chưa xác định kết quả giao dịch. ' +
                    'Cần kiểm tra trạng thái trước khi thực hiện lại.',
                timestamp,
            };
        }

        // Standard NestJS HTTP exceptions.
        if (exception instanceof HttpException) {
            const statusCode = exception.getStatus();

            if (
                Number.isInteger(statusCode) &&
                statusCode >= 400 &&
                statusCode <= 599
            ) {
                const definition = HTTP_ERRORS[statusCode];

                return {
                    statusCode,

                    code:
                        definition?.code ??
                        (
                            statusCode >= 500
                                ? ErrorCode.INTERNAL_ERROR
                                : ErrorCode.HTTP_ERROR
                        ),

                    message:
                        definition?.message ??
                        (
                            statusCode >= 500
                                ? 'Hệ thống phát sinh lỗi nội bộ.'
                                : 'Không thể xử lý yêu cầu.'
                        ),

                    timestamp,
                };
            }
        }

        // Unexpected errors must not expose internal details.
        return {
            statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
            code: ErrorCode.INTERNAL_ERROR,
            message: 'Hệ thống phát sinh lỗi nội bộ.',
            timestamp,
        };
    }
}