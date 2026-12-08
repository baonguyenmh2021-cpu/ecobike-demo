import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';

export type RepairStatus =
  | 'RECEIVED'
  | 'WAITING_APPROVAL'
  | 'IN_PROGRESS'
  | 'QC_DONE'
  | 'READY'
  | 'DELIVERED';

export interface RepairTicketLockRow {
  id: string;
  code: string;
  warranty_request_id: string | null;
  vehicle_unit_id: string;
  customer_id: string | null;
  technician_id: string | null;
  is_warranty: boolean;
  status: string;
  diagnosis: string | null;
  quoted_cost: string | null;
  approved_at: Date | null;
  total_cost: string | null;
  received_at: Date | null;
  delivered_at: Date | null;
  intake_note: string | null;
  customer_approval_ref: string | null;
  quote_version: number;
  approved_quote_version: number | null;
}

const REPAIR_SEQUENCE: Record<string, string[]> = {
  RECEIVED: ['WAITING_APPROVAL', 'IN_PROGRESS'],
  WAITING_APPROVAL: ['IN_PROGRESS'],
  IN_PROGRESS: ['QC_DONE'],
  QC_DONE: ['READY'],
  READY: ['DELIVERED'],
  DELIVERED: [],
};

@Injectable()
export class RepairsPolicyService {
  ensureTransitionAllowed(currentStatus: string, targetStatus: string) {
    if (currentStatus === targetStatus) return;
    const nexts = REPAIR_SEQUENCE[currentStatus] ?? [];
    if (!nexts.includes(targetStatus)) {
      throw new ConflictException(
        `Không thể chuyển thẳng trạng thái từ ${currentStatus} sang ${targetStatus}; cần tuân thủ thứ tự IN_PROGRESS -> QC_DONE -> READY -> DELIVERED.`,
      );
    }
  }

  ensureConsentSatisfiedForWork(ticket: {
    is_warranty: boolean;
    approved_at: Date | null;
    customer_approval_ref: string | null;
    quote_version: number;
    approved_quote_version: number | null;
  }) {
    if (ticket.is_warranty) return;
    if (
      !ticket.approved_at ||
      !ticket.customer_approval_ref ||
      ticket.approved_quote_version === null ||
      ticket.approved_quote_version !== ticket.quote_version
    ) {
      throw new ConflictException(
        `Chưa có xác nhận báo giá của khách cho phiên bản báo giá hiện tại (v${ticket.quote_version}). Vui lòng gửi báo giá và lưu xác nhận trước khi thực hiện.`,
      );
    }
  }
}

export function checkRepairsListQuery(q: Record<string, string>) {
  if (
    Object.keys(q).some((k) => !['page', 'status', 'search'].includes(k)) ||
    Object.values(q).some((v) => typeof v !== 'string')
  ) {
    throw new BadRequestException('Tham số truy vấn không hợp lệ.');
  }
  if (!/^[1-9]\d{0,5}$/.test(q.page ?? '1')) {
    throw new BadRequestException('Trang không hợp lệ.');
  }
  const status = q.status ?? '';
  if (
    ![
      '',
      'RECEIVED',
      'WAITING_APPROVAL',
      'IN_PROGRESS',
      'QC_DONE',
      'READY',
      'DELIVERED',
    ].includes(status)
  ) {
    throw new BadRequestException('Bộ lọc trạng thái phiếu sửa chữa không hợp lệ.');
  }
  const search = (q.search ?? '').trim();
  if (search.length > 100) {
    throw new BadRequestException('Từ khóa tìm kiếm quá dài.');
  }
  return {
    page: Number(q.page ?? '1'),
    status,
    search,
  };
}
