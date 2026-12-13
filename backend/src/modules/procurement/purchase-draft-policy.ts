import { BadRequestException } from '@nestjs/common';

export function normalizeDraftCancellation(expectedVersion: unknown, reason: unknown): {expectedVersion: number; reason: string} {
  if (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || expectedVersion > 2147483647 || typeof reason !== 'string') {
    throw new BadRequestException('Cần phiên bản và lý do hủy nháp hợp lệ.');
  }
  const normalized = reason.trim(), length = Array.from(normalized).length;
  if (length < 5 || length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) {
    throw new BadRequestException('Cần phiên bản và lý do hủy nháp hợp lệ.');
  }
  return {expectedVersion, reason: normalized};
}
