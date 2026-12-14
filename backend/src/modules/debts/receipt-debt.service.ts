import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { exactMoney,toCents } from '../settings/purchase-budget.service';
import { ReceiptDebtDto } from './dto/receipt-debt.dto';

@Injectable()
export class ReceiptDebtService {
  constructor(private readonly tx:TransactionService){}
  async read(id:string,actor:string){return this.tx.run(async client=>{
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.employee(client,actor,false);
    return this.context(client,id,true);
  });}
  private async employee(client:PoolClient,actor:string,lock:boolean){
    if(!(await client.query(`SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' ${lock?'FOR SHARE':''}`,[actor])).rowCount)throw new ForbiddenException('Nhân viên không còn hoạt động.');
  }
  // Caller owns the PO/receipt/debt locks or a single read-only snapshot.
  async context(client:PoolClient,id:string,allowClosedRead=false){
    const source=(await client.query(`SELECT g.id::text AS id,g.code,g.qc_status AS "qcStatus",g.received_at AS "receivedAt",
      p.id::text AS "purchaseOrderId",p.code AS "purchaseOrderCode",p.status AS "purchaseOrderStatus",p.approved_at AS "approvedAt",
      p.supplier_id::text AS "supplierId",s.name AS supplier,p.total_amount::text AS "orderTotal",
      (p.total_amount=(SELECT sum(quantity_ordered*unit_cost) FROM purchase_order_items WHERE purchase_order_id=p.id)) AS "orderTotalMatches"
      FROM goods_receipts g LEFT JOIN purchase_orders p ON p.id=g.purchase_order_id
      LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE g.id=$1`,[id])).rows[0];
    if(!source)throw new NotFoundException('Không tìm thấy phiếu nhận.');
    const lines=(await client.query(`SELECT l.id::text AS id,l.product_id::text AS "productId",l.purchase_order_item_id::text AS "purchaseOrderItemId",
      p.sku,p.name,l.received_qty AS received,l.accepted_qty AS accepted,l.rejected_qty AS rejected,l.pending_qc_qty AS pending,
      l.actual_unit_cost::text AS "unitCost",(l.accepted_qty*l.actual_unit_cost)::text AS "acceptedValue",
      (i.id IS NOT NULL AND i.purchase_order_id=$2 AND i.product_id=l.product_id AND l.actual_unit_cost=i.unit_cost
        AND i.quantity_received<=i.quantity_ordered AND i.quantity_received=(SELECT sum(received_qty) FROM goods_receipt_items WHERE purchase_order_item_id=i.id)) AS "sourceMatches",
      (l.received_qty=(SELECT COALESCE(sum(m.signed_qty),0) FROM stock_movements m WHERE m.source_type='GOODS_RECEIPT'
        AND m.source_id=$1 AND m.source_line_id=l.id AND m.product_id=l.product_id)) AS "movementMatches"
      FROM goods_receipt_items l JOIN products p ON p.id=l.product_id LEFT JOIN purchase_order_items i ON i.id=l.purchase_order_item_id
      WHERE l.goods_receipt_id=$1 ORDER BY l.id`,[id,source.purchaseOrderId])).rows;
    const basis=lines.map(l=>({id:l.id,productId:l.productId,purchaseOrderItemId:l.purchaseOrderItemId,received:l.received,
      accepted:l.accepted,rejected:l.rejected,pending:l.pending,unitCost:l.unitCost}));
    const snapshot=createHash('sha256').update(JSON.stringify({source:{id:source.id,purchaseOrderId:source.purchaseOrderId,
      supplierId:source.supplierId,status:source.purchaseOrderStatus,approvedAt:source.approvedAt},lines:basis})).digest('hex');
    const related=(await client.query(`SELECT d.id::text AS id,d.party_type AS "partyType",d.supplier_id::text AS "supplierId",
      d.total_amount::text AS total,d.paid_amount::text AS paid,d.status,d.due_at AS "dueAt",
      (SELECT COALESCE(sum(amount),0)::text FROM debt_payments WHERE debt_id=d.id) AS "ledgerPaid",
      NOT EXISTS(SELECT 1 FROM debt_payments dp LEFT JOIN cash_transactions c ON c.id=dp.cash_transaction_id WHERE dp.debt_id=d.id
        AND (c.id IS NULL OR c.source_type<>'DEBT_PAYMENT' OR c.source_id<>dp.id OR c.status<>'POSTED' OR c.txn_type<>'OUT' OR c.amount<>dp.amount)) AS "ledgerValid"
      FROM debts d WHERE d.source_type='GOODS_RECEIPT' AND d.source_id=$1 ORDER BY d.id`,[id])).rows;
    const poDebts=(await client.query("SELECT count(*)::int AS count FROM debts WHERE source_type='PURCHASE_ORDER' AND source_id=$1",[source.purchaseOrderId])).rows[0].count;
    const blockers:string[]=[];
    if(!source.purchaseOrderId||!source.supplierId||!source.approvedAt||!['PARTIALLY_RECEIVED','RECEIVED',...(allowClosedRead?['CLOSED']:[])].includes(source.purchaseOrderStatus))blockers.push('SOURCE_NOT_RECEIVED');
    const frozen=(await client.query(`SELECT after_json->'result'->'transmission'->'supplier'->>'id' AS supplier FROM audit_logs
      WHERE action='PROCUREMENT_OPERATION' AND after_json->'payload'->>'action'='RECORD_SUPPLIER_SEND'
        AND after_json->'result'->>'id'=$1 ORDER BY id DESC LIMIT 1`,[source.purchaseOrderId])).rows[0];
    if(!source.orderTotalMatches||(frozen&&frozen.supplier!==source.supplierId))blockers.push('PO_REQUIRES_RECONCILIATION');
    if(!lines.length||lines.some(l=>!l.sourceMatches||!l.movementMatches||l.unitCost===null||l.accepted+l.rejected+l.pending!==l.received))blockers.push('RECEIPT_REQUIRES_RECONCILIATION');
    const amount=lines.some(l=>l.unitCost===null)?null:lines.reduce((sum,l)=>sum+toCents(l.unitCost)*BigInt(l.accepted),0n);
    if(amount===null||amount<=0n)blockers.push('NO_ACCEPTED_VALUE');else if(amount>999999999999999999n)blockers.push('AMOUNT_EXCEEDS_STORAGE');
    if(poDebts>0)blockers.push('EXISTING_PO_DEBT');
    if(related.length>1)blockers.push('DUPLICATE_RECEIPT_DEBTS');
    const debt=related.length===1&&related[0].partyType==='SUPPLIER'&&related[0].supplierId===source.supplierId?related[0]:null;
    if(related.length&&!debt)blockers.push('DEBT_PARTY_MISMATCH');
    if(debt){
      if(!['OPEN','PARTIALLY_PAID','PAID'].includes(debt.status)||toCents(debt.paid)>toCents(debt.total)||!debt.ledgerValid||toCents(debt.ledgerPaid)!==toCents(debt.paid))blockers.push('DEBT_REQUIRES_RECONCILIATION');
      const recorded=toCents(debt.total),paid=toCents(debt.paid),expectedStatus=paid===0n?'OPEN':paid===recorded?'PAID':'PARTIALLY_PAID';
      if(debt.status!==expectedStatus&&!blockers.includes('DEBT_REQUIRES_RECONCILIATION'))blockers.push('DEBT_REQUIRES_RECONCILIATION');
      if(amount!==null&&toCents(debt.total)>amount)blockers.push('RECORDED_DEBT_EXCEEDS_ACCEPTED');
      if(amount!==null&&toCents(debt.total)===amount)blockers.push('ALREADY_RECORDED');
    }
    const proof=debt?(await client.query(`SELECT after_json->'evidence' AS evidence FROM audit_logs WHERE action='RECEIPT_DEBT_CONFIRMED'
      AND entity='debts' AND entity_id=$1 ORDER BY id DESC LIMIT 1`,[debt.id])).rows[0]?.evidence??null:null;
    const observedAt=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now;
    return {source,lines,snapshot,acceptedValue:amount===null?null:exactMoney(amount),debt,proof,blockers,observedAt};
  }
  async confirm(id:string,input:ReceiptDebtDto,key:string,actor:string){
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    const reference=input.reference.trim(),reason=input.reason.trim();let url:URL;
    try{url=new URL(input.evidenceUrl);}catch{throw new BadRequestException('URL bằng chứng không hợp lệ.');}
    if(url.protocol!=='https:'||url.username||url.password||reference.length<5||reason.length<5||/[\x00-\x1f\x7f]/.test(reference+reason))throw new BadRequestException('Chứng từ xác nhận không hợp lệ.');
    const payload={receiptId:id,...input,reference,reason,evidenceUrl:url.href,dueAt:input.dueAt===null?null:new Date(input.dueAt).toISOString()},
      operationKey=`receipt-debt:${key.toLowerCase()}`,fingerprint=createHash('sha256').update(JSON.stringify({actor,payload})).digest('hex');
    return this.tx.run(async client=>{
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);await this.employee(client,actor,true);
      const prior=(await client.query("SELECT after_json FROM audit_logs WHERE action='RECEIPT_DEBT_CONFIRMED' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1",[operationKey])).rows[0];
      if(prior){if(prior.after_json.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');return prior.after_json.result;}
      const source=(await client.query('SELECT purchase_order_id FROM goods_receipts WHERE id=$1',[id])).rows[0];
      if(!source?.purchase_order_id)throw new ConflictException('Phiếu nhận chưa có nguồn PO hợp lệ.');
      await client.query('SELECT id FROM purchase_orders WHERE id=$1 FOR UPDATE',[source.purchase_order_id]);
      await client.query('SELECT id FROM goods_receipts WHERE id=$1 FOR UPDATE',[id]);
      await client.query('SELECT id FROM debts WHERE source_type=$1 AND source_id=$2 ORDER BY id FOR UPDATE',['GOODS_RECEIPT',id]);
      const context=await this.context(client,id);
      if(context.snapshot!==input.expectedSnapshot||(context.debt?.total??null)!==(input.expectedDebtTotal===null?null:exactMoney(toCents(input.expectedDebtTotal))))throw new ConflictException('Nguồn QC hoặc công nợ đã thay đổi; tải lại để đối chiếu.');
      if(context.blockers.length)throw new ConflictException('Chứng từ cần đối soát hoặc không có giá trị QC đạt bổ sung.');
      const target=context.acceptedValue!,before=context.debt,paid=before?toCents(before.paid):0n,status=paid===0n?'OPEN':paid===toCents(target)?'PAID':'PARTIALLY_PAID';
      let debtId:string;
      if(before){debtId=before.id;await client.query('UPDATE debts SET total_amount=$2,status=$3,due_at=$4 WHERE id=$1',[debtId,target,status,payload.dueAt]);}
      else debtId=(await client.query(`INSERT INTO debts(party_type,supplier_id,source_type,source_id,total_amount,paid_amount,status,due_at)
        VALUES ('SUPPLIER',$1,'GOODS_RECEIPT',$2,$3,0,'OPEN',$4) RETURNING id`,[context.source.supplierId,id,target,payload.dueAt])).rows[0].id;
      const result={debtId,receiptId:id,totalAmount:target,paidAmount:exactMoney(paid),status,changed:true};
      const evidence={reference,evidenceUrl:url.href,reason,dueAt:payload.dueAt,basis:'QC_ACCEPTED',snapshot:context.snapshot,
        acceptedValue:target,source:context.source,lines:context.lines,confirmedAt:(await client.query('SELECT clock_timestamp() now')).rows[0].now};
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json) VALUES ($1,'RECEIPT_DEBT_CONFIRMED','debts',$2,$3::jsonb,$4::jsonb)`,
        [actor,debtId,JSON.stringify(before),JSON.stringify({operationKey,fingerprint,payload,result,evidence})]);
      return result;
    });
  }
}
