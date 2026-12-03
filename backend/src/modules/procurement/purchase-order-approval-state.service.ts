import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';

export interface ApprovalPurchaseOrder {
  id: string; code: string; createdBy: string; supplierId: string; status: string; version: number; total: string; approvedAt:Date|null;
}
export interface ApprovalPurchaseLine {
  productId: string; sku: string; name: string; quantity: number; received: number; unitCost: string; status: string;
}
@Injectable()
export class PurchaseOrderApprovalStateService {
  async load(client: PoolClient, id: string, lock: boolean) {
    const po = (await client.query<ApprovalPurchaseOrder>(`SELECT id::text AS id,code,created_by::text AS "createdBy",
      supplier_id::text AS "supplierId",status,version,total_amount::text AS total,approved_at AS "approvedAt" FROM purchase_orders WHERE id=$1
      ${lock ? 'FOR UPDATE' : ''}`, [id])).rows[0];
    if (!po) throw new NotFoundException('Không tìm thấy đơn nhập.');
    const supplier = (await client.query<{name: string; status: string}>(`SELECT name,status FROM suppliers WHERE id=$1 ${lock ? 'FOR SHARE' : ''}`, [po.supplierId])).rows[0];
    const lines = (await client.query<ApprovalPurchaseLine>(`SELECT i.product_id::text AS "productId",p.sku,p.name,
      i.quantity_ordered AS quantity,i.quantity_received AS received,i.unit_cost::text AS "unitCost",p.status
      FROM purchase_order_items i JOIN products p ON p.id=i.product_id WHERE i.purchase_order_id=$1
      ORDER BY i.product_id ${lock ? 'FOR SHARE OF i,p' : ''}`, [id])).rows;
    return {...po, supplier: supplier?.name ?? '', supplierStatus: supplier?.status ?? '', lines};
  }

  async applyDecision(client: PoolClient, id: string, version: number, decision: 'APPROVED' | 'REJECTED') {
    if (version >= 2147483647) throw new ConflictException('Phiên bản đơn vượt giới hạn.');
    const changed = await client.query(`UPDATE purchase_orders SET status=$3::text,version=version+1,
      approved_at=CASE WHEN $3::text='APPROVED' THEN now() ELSE NULL END
      WHERE id=$1 AND version=$2 AND status='SUBMITTED'`, [id, version, decision]);
    if (changed.rowCount !== 1) throw new ConflictException('Đơn nhập đã thay đổi.');
  }

  async markSent(client:PoolClient,id:string,version:number){
    const changed=await client.query("UPDATE purchase_orders SET status='SENT',version=version+1 WHERE id=$1 AND status='APPROVED' AND version=$2",[id,version]);
    if(changed.rowCount!==1)throw new ConflictException('Đơn nhập đã thay đổi.');
  }
}
