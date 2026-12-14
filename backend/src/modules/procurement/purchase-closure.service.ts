import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {RBAC_GRAPH_LOCK_KEY} from '../rbac/rbac.service';
import {ReceiptDebtService} from '../debts/receipt-debt.service';
import {ReceiptDispositionRequestsService} from '../approvals/receipt-disposition-requests.service';
import {toCents} from '../settings/purchase-budget.service';
import {ConfirmPurchaseClosureDto,ClosePurchaseDto} from './purchase-closure.dto';
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(JSON.parse(JSON.stringify(v))))).digest('hex');
const note=(v:string,max=1000)=>{v=v.trim();if(v.length<5||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw new BadRequestException('Cần nội dung đối soát hợp lệ.');return v;};
@Injectable()
export class PurchaseClosureService {
  constructor(private readonly tx:TransactionService,private readonly sessions:SessionService,private readonly receiptDebts:ReceiptDebtService,private readonly dispositionRequests:ReceiptDispositionRequestsService){}
  private async reader(c:PoolClient,actor:string,token:string|null){
    const role=(await c.query('SELECT r.code FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1',[actor])).rows[0]?.code;
    const kind=role==='ACCOUNTANT'?'ACCOUNTANT':'WAREHOUSE_STAFF';await this.authorize(c,actor,token,kind);return kind;
  }
  queue(page:number,actor:string,token:string|null){return this.tx.run(async c=>{
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.reader(c,actor,token);
    const total=Number((await c.query("SELECT count(*) FROM purchase_orders WHERE status IN ('RECEIVED','CLOSED')")).rows[0].count);
    const rows=(await c.query(`SELECT p.id::text AS id,p.code,p.status,s.name AS supplier FROM purchase_orders p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.status IN ('RECEIVED','CLOSED') ORDER BY p.id DESC LIMIT 20 OFFSET $1`,[(page-1)*20])).rows;
    return {page,pageSize:20,total,rows};
  });}
  private async authorize(c:PoolClient,actor:string,token:string|null,kind:'ACCOUNTANT'|'WAREHOUSE_STAFF',lock=false){
    if(lock){await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[RBAC_GRAPH_LOCK_KEY]);await c.query('SELECT id FROM users WHERE id=$1 FOR SHARE',[actor]);}
    await this.sessions.requirePermissionOnClient(c,token,actor,kind==='ACCOUNTANT'?'UC40':'UC31');
    const role=(await c.query(`SELECT r.code FROM users u JOIN roles r ON r.id=u.role_id JOIN employees e ON e.user_id=u.id WHERE u.id=$1 AND u.status='ACTIVE' AND NOT u.must_change_password AND e.status='ACTIVE' ${lock?'FOR SHARE OF r,e':''}`,[actor])).rows[0]?.code;
    if(role!==kind)throw new ForbiddenException('Cần đúng vai trò Kế toán hoặc Kho.');
  }
  private async source(c:PoolClient,id:string,lock=false){
    const po=(await c.query(`SELECT p.id::text AS id,p.code,p.status,p.version,p.supplier_id::text AS "supplierId",s.name AS supplier,p.total_amount::text AS total,p.approved_at AS "approvedAt" FROM purchase_orders p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=$1 ${lock?'FOR UPDATE OF p':''}`,[id])).rows[0];
    if(!po)throw new NotFoundException('Không tìm thấy PO.');
    const lines=(await c.query(`SELECT i.id::text AS id,i.product_id::text AS "productId",i.quantity_ordered AS ordered,i.quantity_received AS received,i.unit_cost::text AS cost FROM purchase_order_items i WHERE i.purchase_order_id=$1 ORDER BY i.id ${lock?'FOR UPDATE':''}`,[id])).rows;
    const receipts=(await c.query(`SELECT g.id::text AS id,g.code FROM goods_receipts g WHERE g.purchase_order_id=$1 ORDER BY g.id ${lock?'FOR UPDATE':''}`,[id])).rows;
    if(lock)await c.query(`SELECT d.id FROM debts d WHERE (d.source_type='PURCHASE_ORDER' AND d.source_id=$1) OR (d.source_type='GOODS_RECEIPT' AND d.source_id IN(SELECT id FROM goods_receipts WHERE purchase_order_id=$1)) ORDER BY d.id FOR UPDATE`,[id]);
    const blockers=new Set<string>();
    if(po.status!=='RECEIVED'||!po.approvedAt||!po.supplierId||!po.supplier||po.version>=2147483647)blockers.add('PO_NOT_READY');
    if(!lines.length||lines.some(l=>l.ordered<=0||l.received!==l.ordered)||!receipts.length)blockers.add('INCOMPLETE_RECEIPT');
    if((await c.query(`SELECT i.id FROM purchase_order_items i WHERE i.purchase_order_id=$1 AND i.quantity_received IS DISTINCT FROM (SELECT sum(g.received_qty) FROM goods_receipt_items g JOIN goods_receipts r ON r.id=g.goods_receipt_id WHERE g.purchase_order_item_id=i.id AND r.purchase_order_id=$1)`,[id])).rowCount)blockers.add('INCOMPLETE_RECEIPT');
    if(!lines.length||lines.reduce((sum,l)=>sum+toCents(l.cost)*BigInt(l.ordered),0n)!==toCents(po.total))blockers.add('PRICE_RECONCILIATION_REQUIRED');
    const contexts=[];
    for(const receipt of receipts){
      const ctx=await this.receiptDebts.context(c,receipt.id,true);
      const debts=(await c.query(`SELECT a.id::text AS id,a.user_id::text AS actor,a.after_json AS proof FROM audit_logs a WHERE a.action='RECEIPT_DEBT_CONFIRMED' AND a.entity='debts' AND a.entity_id=$1 ORDER BY a.id DESC LIMIT 1`,[ctx.debt?.id??null])).rows;
      const debtProof=debts[0]??null;
      for(const b of ctx.blockers)if(!['ALREADY_RECORDED','NO_ACCEPTED_VALUE'].includes(b))blockers.add(b);
      if(ctx.lines.some(l=>l.pending!==0))blockers.add('PENDING_QC');
      if(ctx.acceptedValue===null)blockers.add('MISSING_COST');
      else if(toCents(ctx.acceptedValue)>0n){
        const d=ctx.debt;
        if(!d||d.status!=='PAID'||toCents(d.total)!==toCents(ctx.acceptedValue)||toCents(d.paid)!==toCents(d.total)||!d.ledgerValid||toCents(d.ledgerPaid)!==toCents(d.paid))blockers.add('LIABILITY_NOT_SETTLED');
        const proof=debtProof?.proof?.evidence;
        const basis=(ls:any[])=>Array.isArray(ls)&&ls.every(l=>l&&typeof l==='object'&&!Array.isArray(l))?ls.map(l=>({id:l.id,productId:l.productId,purchaseOrderItemId:l.purchaseOrderItemId,received:l.received,accepted:l.accepted,unitCost:l.unitCost})):null;
        if(!debtProof||debtProof.proof?.result?.debtId!==d?.id||debtProof.proof?.result?.receiptId!==receipt.id||proof?.acceptedValue!==ctx.acceptedValue||proof?.source?.purchaseOrderId!==id||proof?.source?.supplierId!==po.supplierId||!Array.isArray(proof?.lines)||hash(basis(proof.lines))!==hash(basis(ctx.lines))||!proof?.reference||!proof?.evidenceUrl)blockers.add('MISSING_LIABILITY_PROOF');
      }else if(ctx.debt)blockers.add('UNEXPECTED_LIABILITY');
      const payments=(await c.query(`SELECT dp.id::text AS id,dp.amount::text AS amount,dp.cash_transaction_id::text AS cash,
        (dp.amount>0 AND x.id IS NOT NULL AND x.source_type IS NOT DISTINCT FROM 'DEBT_PAYMENT' AND x.source_id IS NOT DISTINCT FROM dp.id AND x.status IS NOT DISTINCT FROM 'POSTED' AND x.txn_type IS NOT DISTINCT FROM 'OUT' AND x.amount IS NOT DISTINCT FROM dp.amount
        AND (SELECT count(*) FROM debt_payments q WHERE q.cash_transaction_id=x.id)=1
        AND (SELECT count(*) FROM cash_transactions q WHERE q.source_type='DEBT_PAYMENT' AND q.source_id=dp.id)=1
        AND EXISTS(SELECT 1 FROM audit_logs a WHERE a.action='SUPPLIER_DEBT_PAID' AND a.entity='debts' AND a.entity_id=dp.debt_id AND a.after_json->>'debtPaymentId'=dp.id::text AND a.after_json->>'cashTransactionId'=x.id::text)) AS valid
        FROM debt_payments dp LEFT JOIN cash_transactions x ON x.id=dp.cash_transaction_id WHERE dp.debt_id=$1 ORDER BY dp.id`,[ctx.debt?.id??null])).rows;
      if(payments.some(p=>p.valid!==true))blockers.add('PAYMENT_PROOF_INVALID');
      const movements=(await c.query(`SELECT m.id::text AS id,m.source_line_id::text AS item,m.signed_qty AS quantity,m.operation_key AS operation,m.vehicle_unit_id::text AS unit,m.product_id::text AS product,m.unit_cost::text AS cost FROM stock_movements m WHERE m.source_type='RECEIPT_DISPOSITION' AND m.source_id=$1 ORDER BY m.id`,[receipt.id])).rows;
      const executions=(await c.query(`SELECT a.id::text AS id,a.entity_id::text AS request,a.after_json AS proof,r.request_payload AS package,r.status,r.approver_id::text AS approver,r.requested_by::text AS requester FROM audit_logs a LEFT JOIN approval_requests r ON r.id=a.entity_id WHERE a.action='RECEIPT_DISPOSITION_EXECUTED' AND a.entity='approval_requests' AND r.ref_id=$1 AND r.ref_type='goods_receipts' ORDER BY a.id`,[receipt.id])).rows;
      for(const e of executions){
        const ms=movements.filter(m=>m.operation?.startsWith(`RD:${e.request}:`)),units=ms.filter(m=>m.unit!==null).map(m=>m.unit).sort();
        if(!await this.dispositionRequests.completedProofOnClient(c,e.request,receipt.id)||ms.reduce((n,m)=>n-m.quantity,0)!==e.package?.quantity||!Array.isArray(e.package?.unitIds)||hash(units)!==hash([...e.package.unitIds].sort()))blockers.add('MISSING_DISPOSITION_PROOF');
      }
      for(const l of ctx.lines){
        const ms=movements.filter(m=>m.item===l.id);
        if(ms.reduce((n,m)=>n-m.quantity,0)!==l.rejected||ms.some(m=>m.quantity>=0||m.product!==l.productId||m.cost!==l.unitCost))blockers.add('UNRESOLVED_REJECTED_STOCK');
        for(const m of ms){const e=executions.find(e=>m.operation===`RD:${e.request}:${m.unit??l.id}`);if(!e||e.status!=='APPROVED'||e.approver===e.requester||e.package?.itemId!==l.id||e.proof?.packageHash!==hash(e.package)||e.proof?.result?.status!=='EXECUTED'||!e.proof?.execution?.reference||!e.proof?.execution?.evidenceUrl)blockers.add('MISSING_DISPOSITION_PROOF');}
      }
      if(movements.some(m=>!ctx.lines.some(l=>l.id===m.item)))blockers.add('UNLINKED_DISPOSITION');
      // Internal evidence is hashed, never exposed as a raw audit projection.
      contexts.push({receipt,lines:ctx.lines,snapshot:ctx.snapshot,acceptedValue:ctx.acceptedValue,debt:ctx.debt,debtProof,payments,movements,executions});
    }
    const snapshot=hash({po,lines,contexts});
    const confirmation=(await c.query(`SELECT a.id::text AS id,a.user_id::text AS "actorId",a.occurred_at AS "confirmedAt",a.after_json->'evidence' AS evidence FROM audit_logs a WHERE a.action='PURCHASE_CLOSURE_CONFIRMED' AND a.entity='purchase_orders' AND a.entity_id=$1 ORDER BY a.id DESC LIMIT 1`,[id])).rows[0]??null;
    if(confirmation){
      const op=(await c.query(`SELECT a.after_json AS proof FROM audit_logs a WHERE a.action='PURCHASE_CLOSURE_OPERATION' AND a.entity='purchase_orders' AND a.entity_id=$1 AND a.user_id=$2 AND a.after_json->'result'->>'confirmationId'=$3 AND a.after_json->'result'->>'status'='CONFIRMED' ORDER BY a.id LIMIT 1`,[id,confirmation.actorId,confirmation.id])).rows[0]?.proof;
      confirmation.valid=Boolean(op&&op.result?.id===id&&op.result?.version===confirmation.evidence?.version&&op.fingerprint===hash({actor:confirmation.actorId,id,intent:{action:'CONFIRM',...confirmation.evidence}}));
    }
    // Unproven/malformed legacy evidence remains in audit history. Return only
    // the reviewed projection, never arbitrary keys or an unsafe render shape.
    const publicConfirmation=confirmation?{id:confirmation.id,actorId:confirmation.actorId,confirmedAt:confirmation.confirmedAt,valid:confirmation.valid,
      evidence:confirmation.valid?{snapshot:confirmation.evidence.snapshot,version:confirmation.evidence.version,reference:confirmation.evidence.reference,evidenceUrl:confirmation.evidence.evidenceUrl,reason:confirmation.evidence.reason}:null}:null;
    return {po,lines,snapshot,blockers:[...blockers],receipts:contexts.map(x=>({id:x.receipt.id,code:x.receipt.code,acceptedValue:x.acceptedValue,debtId:x.debt?.id??null,paid:x.debt?.paid??null})),confirmation:publicConfirmation,observedAt:(await c.query('SELECT clock_timestamp() now')).rows[0].now};
  }
  read(id:string,actor:string,token:string|null){return this.tx.run(async c=>{
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const kind=await this.reader(c,actor,token),source=await this.source(c,id);
    const closed=(await c.query(`SELECT a.id::text AS id,a.user_id::text AS "actorId",a.occurred_at AS "closedAt",a.after_json->>'reason' AS reason FROM audit_logs a WHERE a.action='PURCHASE_CLOSED' AND a.entity='purchase_orders' AND a.entity_id=$1 ORDER BY a.id LIMIT 1`,[id])).rows[0]??null;
    return {...source,closed,canConfirm:kind==='ACCOUNTANT',canClose:kind==='WAREHOUSE_STAFF'};
  });}
  private operation(id:string,key:string,actor:string,token:string|null,kind:'ACCOUNTANT'|'WAREHOUSE_STAFF',intent:unknown,work:(c:PoolClient)=>Promise<unknown>){
    if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key))throw new BadRequestException('Cần khóa thao tác UUID.');
    const operationKey=`PO_CLOSURE:${key.toLowerCase()}`,fingerprint=hash({actor,id,intent});
    return this.tx.run(async c=>{
      await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);await this.authorize(c,actor,token,kind,true);
      const previous=(await c.query(`SELECT after_json FROM audit_logs WHERE action='PURCHASE_CLOSURE_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1`,[operationKey])).rows[0]?.after_json;
      if(previous){if(previous.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');return previous.result;}
      const result=await work(c);await this.authorize(c,actor,token,kind);
      await c.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'PURCHASE_CLOSURE_OPERATION','purchase_orders',$2,$3::jsonb)`,[actor,id,JSON.stringify({operationKey,fingerprint,result})]);return result;
    });
  }
  confirm(id:string,input:ConfirmPurchaseClosureDto,key:string,actor:string,token:string|null){
    const evidence={reference:note(input.reference,160),reason:note(input.reason),evidenceUrl:input.evidenceUrl.trim(),snapshot:input.expectedSnapshot,version:input.expectedVersion};
    try{const url=new URL(evidence.evidenceUrl);if(url.protocol!=='https:'||url.username||url.password)throw Error();evidence.evidenceUrl=url.href;}catch{throw new BadRequestException('Cần URL HTTPS hợp lệ.');}
    return this.operation(id,key,actor,token,'ACCOUNTANT',{action:'CONFIRM',...evidence},async c=>{
      const s=await this.source(c,id,true);if(s.snapshot!==input.expectedSnapshot||s.po.version!==input.expectedVersion||s.blockers.length)throw new ConflictException('PO chưa đủ điều kiện hoặc nguồn đã đổi; đối soát lại.');
      const a=(await c.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'PURCHASE_CLOSURE_CONFIRMED','purchase_orders',$2,$3::jsonb) RETURNING id::text AS id`,[actor,id,JSON.stringify({evidence})])).rows[0];
      return {id,confirmationId:a.id,status:'CONFIRMED',version:s.po.version};
    });
  }
  close(id:string,input:ClosePurchaseDto,key:string,actor:string,token:string|null){
    const reason=note(input.reason);return this.operation(id,key,actor,token,'WAREHOUSE_STAFF',{action:'CLOSE',...input,reason},async c=>{
      const s=await this.source(c,id,true),a=s.confirmation;
      if(s.snapshot!==input.expectedSnapshot||s.po.version!==input.expectedVersion||s.blockers.length||!a?.valid||a.id!==input.confirmationId||a.actorId===actor||a.evidence?.snapshot!==s.snapshot||a.evidence?.version!==s.po.version)throw new ConflictException('Cần xác nhận kế toán độc lập còn khớp nguồn hiện tại.');
      const changed=await c.query(`UPDATE purchase_orders SET status='CLOSED',version=version+1 WHERE id=$1 AND status='RECEIVED' AND version=$2 RETURNING version`,[id,input.expectedVersion]);
      if(changed.rowCount!==1)throw new ConflictException('PO đã thay đổi.');
      const result={id,status:'CLOSED',version:changed.rows[0].version,confirmationId:a.id};
      await c.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json) VALUES($1,'PURCHASE_CLOSED','purchase_orders',$2,$3::jsonb,$4::jsonb)`,[actor,id,JSON.stringify(s.po),JSON.stringify({reason,snapshot:s.snapshot,confirmationId:a.id,result})]);return result;
    });
  }
}
