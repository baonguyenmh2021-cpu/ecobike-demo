import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { toCents } from '../settings/purchase-budget.service';

@Injectable()
export class DebtSourceService {
  constructor(private readonly transactions:TransactionService){}
  async inspect(id:string,actor:string){return this.transactions.run(async client=>{
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    if(!(await client.query("SELECT 1 FROM employees WHERE user_id=$1 AND status='ACTIVE'",[actor])).rowCount)throw new ForbiddenException('Nhân viên không còn hoạt động.');
    const debt=(await client.query(`SELECT id::text AS id,party_type,supplier_id::text AS supplier_id,source_type,source_id::text AS source_id,
      total_amount::text AS total,paid_amount::text AS paid,status,clock_timestamp() AS "observedAt" FROM debts WHERE id=$1`,[id])).rows[0];
    if(!debt)throw new NotFoundException('Không tìm thấy khoản công nợ.');
    const base={debtId:id,sourceType:debt.source_type,sourceId:debt.source_id,observedAt:debt.observedAt,
      recordedTotal:debt.total,recordedPaid:debt.paid,debtStatus:debt.status};
    if(debt.party_type!=='SUPPLIER'||!['PURCHASE_ORDER','GOODS_RECEIPT'].includes(debt.source_type))return {...base,state:'UNSUPPORTED',source:null,warnings:[]};
    let poId=debt.source_id,receipt:null|{id:string;code:string;qcStatus:string;receivedAt:Date}=null;
    if(debt.source_type==='GOODS_RECEIPT'){
      const g=(await client.query(`SELECT g.id::text AS id,g.code,g.qc_status AS "qcStatus",g.received_at AS "receivedAt",
        g.purchase_order_id::text AS "poId",p.supplier_id::text AS "supplierId" FROM goods_receipts g
        LEFT JOIN purchase_orders p ON p.id=g.purchase_order_id WHERE g.id=$1`,[debt.source_id])).rows[0];
      if(!g)return {...base,state:'MISSING',source:null,warnings:['SOURCE_MISSING']};
      if(!g.poId||!g.supplierId)return {...base,state:'UNLINKED_RECEIPT',source:null,warnings:['RECEIPT_PO_MISSING']};
      if(g.supplierId!==debt.supplier_id)return {...base,state:'PARTY_MISMATCH',source:null,warnings:['SOURCE_PARTY_MISMATCH']};
      poId=g.poId;receipt={id:g.id,code:g.code,qcStatus:g.qcStatus,receivedAt:g.receivedAt};
    }
    const po=(await client.query(`SELECT id::text AS id,code,status,supplier_id::text AS "supplierId",approved_at AS "approvedAt",total_amount::text AS total
      FROM purchase_orders WHERE id=$1`,[poId])).rows[0];
    if(!po)return {...base,state:'MISSING',source:null,warnings:['SOURCE_MISSING']};
    if(po.supplierId!==debt.supplier_id)return {...base,state:'PARTY_MISMATCH',source:null,warnings:['SOURCE_PARTY_MISMATCH']};
    const lines=(await client.query(`SELECT count(*)::int AS count,COALESCE(sum(quantity_ordered*unit_cost),0)::text AS total,
      COALESCE(sum(quantity_ordered),0)::text AS ordered,COALESCE(sum(quantity_received),0)::text AS received
      FROM purchase_order_items WHERE purchase_order_id=$1`,[poId])).rows[0];
    const qc=await this.receiptSummary(client,poId,receipt?.id??null);
    const duplicates=(await client.query(`SELECT count(*) FILTER(WHERE d.source_type=$2 AND d.source_id=$3)::int AS "sameSourceCount",
      count(*) FILTER(WHERE d.source_type='PURCHASE_ORDER')::int AS "poDebtCount",
      count(*) FILTER(WHERE d.source_type='GOODS_RECEIPT')::int AS "receiptDebtCount"
      FROM debts d WHERE d.party_type='SUPPLIER' AND ((d.source_type='PURCHASE_ORDER' AND d.source_id=$1)
        OR (d.source_type='GOODS_RECEIPT' AND EXISTS (SELECT 1 FROM goods_receipts g WHERE g.id=d.source_id AND g.purchase_order_id=$1)))`,
      [poId,debt.source_type,debt.source_id])).rows[0];
    const warnings:string[]=[];
    if(!po.approvedAt)warnings.push('PO_APPROVAL_MISSING');
    if(!['SENT','PARTIALLY_RECEIVED','RECEIVED','CLOSED'].includes(po.status))warnings.push('PO_NOT_RECEIVING');
    if(!lines.count||toCents(lines.total)!==toCents(po.total))warnings.push('PO_LINE_TOTAL_MISMATCH');
    if(qc.invalidLines>0)warnings.push('RECEIPT_LINE_MISMATCH');
    if(qc.missingCost>0)warnings.push('RECEIPT_COST_MISSING');
    if(qc.movementMismatches>0)warnings.push('PHYSICAL_LEDGER_MISMATCH');
    if(duplicates.sameSourceCount>1)warnings.push('DUPLICATE_SOURCE_DEBTS');
    if(duplicates.poDebtCount>0&&duplicates.receiptDebtCount>0)warnings.push('MIXED_PO_RECEIPT_DEBTS');
    return {...base,state:'MATCHED',source:{purchaseOrderId:po.id,purchaseOrderCode:po.code,purchaseOrderStatus:po.status,
      approvedAt:po.approvedAt,orderTotal:po.total,orderLineTotal:lines.total,ordered:lines.ordered,receivedOnOrder:lines.received,
      receipt,qc,...duplicates},warnings};
  });}
  private async receiptSummary(client:PoolClient,poId:string,receiptId:string|null){
    return (await client.query(`SELECT count(DISTINCT g.id)::int AS "receiptCount",COALESCE(sum(l.received_qty),0)::text AS received,
      COALESCE(sum(l.accepted_qty),0)::text AS accepted,COALESCE(sum(l.rejected_qty),0)::text AS rejected,
      COALESCE(sum(l.pending_qc_qty),0)::text AS pending,
      CASE WHEN count(*) FILTER(WHERE l.received_qty>0 AND l.actual_unit_cost IS NULL)>0 THEN NULL ELSE COALESCE(sum(l.received_qty*l.actual_unit_cost),0)::text END AS "receivedValue",
      CASE WHEN count(*) FILTER(WHERE l.accepted_qty>0 AND l.actual_unit_cost IS NULL)>0 THEN NULL ELSE COALESCE(sum(l.accepted_qty*l.actual_unit_cost),0)::text END AS "acceptedValue",
      count(*) FILTER(WHERE l.received_qty>0 AND l.actual_unit_cost IS NULL)::int AS "missingCost",
      count(*) FILTER(WHERE l.id IS NOT NULL AND (p.id IS NULL OR p.purchase_order_id<>g.purchase_order_id OR p.product_id<>l.product_id))::int AS "invalidLines",
      count(*) FILTER(WHERE l.id IS NOT NULL AND l.received_qty<>(SELECT COALESCE(sum(signed_qty),0) FROM stock_movements m
        WHERE m.source_type='GOODS_RECEIPT' AND m.source_id=g.id AND m.source_line_id=l.id AND m.product_id=l.product_id))::int AS "movementMismatches"
      FROM goods_receipts g LEFT JOIN goods_receipt_items l ON l.goods_receipt_id=g.id LEFT JOIN purchase_order_items p ON p.id=l.purchase_order_item_id
      WHERE g.purchase_order_id=$1 AND ($2::bigint IS NULL OR g.id=$2)`,[poId,receiptId])).rows[0];
  }
}
