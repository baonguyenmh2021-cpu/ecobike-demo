import { ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { PoolClient } from 'pg';

@Injectable()
export class PurchaseApprovalRequestsService {
  // Procurement must hold the PO row lock before requesting approval.
  async create(client: PoolClient, input: {id: string; actor: string; total: string; version: number;
    supplier: {id: string; name: string}; lines: Array<{productId: string; sku: string; name: string; quantity: number; unitCost: string}>}) {
    if ((await client.query("SELECT id FROM approval_requests WHERE approval_type='PURCHASE_ORDER' AND ref_type='purchase_orders' AND ref_id=$1 AND status IN ('DRAFT','SUBMITTED','PENDING')", [input.id])).rowCount) throw new ConflictException('Đơn đã có yêu cầu duyệt, cần kiểm tra lại.');
    const setting = (await client.query<{setting_value: string}>("SELECT setting_value FROM system_settings WHERE setting_key='MANAGER_PO_LIMIT' FOR SHARE")).rows[0]?.setting_value;
    if (!setting || !/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(setting)) throw new ServiceUnavailableException('Hạn mức duyệt đơn nhập chưa được cấu hình hợp lệ.');
    const cents = (value: string) => { const [whole, fraction = ''] = value.split('.'); return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')); };
    const limit = cents(setting);
    if (limit <= 0n) throw new ServiceUnavailableException('Hạn mức duyệt đơn nhập phải lớn hơn không.');
    const approvalUseCase = cents(input.total) <= limit ? 'UC50' : 'UC58';
    const row = (await client.query<{id: string}>(`INSERT INTO approval_requests(approval_type,ref_type,ref_id,requested_by,
      requested_amount,status,requested_version,request_payload) VALUES ('PURCHASE_ORDER','purchase_orders',$1,$2,$3,'SUBMITTED',$4,$5::jsonb) RETURNING id`,
    [input.id, input.actor, input.total, input.version, JSON.stringify({version: input.version, approvalUseCase,
      managerLimit: `${limit / 100n}.${(limit % 100n).toString().padStart(2, '0')}`, supplier: input.supplier, lines: input.lines})])).rows[0];
    return {approvalId: row.id, approvalUseCase};
  }
}
