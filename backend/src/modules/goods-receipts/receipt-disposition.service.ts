import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {RBAC_GRAPH_LOCK_KEY} from '../rbac/rbac.service';
import {ReceiptDispositionRequestsService} from '../approvals/receipt-disposition-requests.service';
import {InventoryReceiptService} from '../inventory/inventory-receipt.service';
import {purchaseId} from '../procurement/procurement.service';
import {ProposeReceiptDispositionDto,DecideReceiptDispositionDto,ExecuteReceiptDispositionDto,SupersedeReceiptDispositionDto} from './receipt-disposition.dto';
const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,value])=>[k,ordered(value)])):v;
const hash=(value:unknown)=>{
  const json=JSON.parse(JSON.stringify(value)??'null');
  return createHash('sha256').update(JSON.stringify(ordered(json))).digest('hex');
};
const text=(value:string,max=1000)=>{const v=value.trim();if(v.length<5||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw new BadRequestException('Cần nội dung và chứng từ hợp lệ.');return v;};
@Injectable()
export class ReceiptDispositionService {
  constructor(private readonly tx:TransactionService,private readonly sessions:SessionService,private readonly requests:ReceiptDispositionRequestsService,private readonly inventory:InventoryReceiptService){}
  private async authorize(c:PoolClient,actor:string,token:string|null,owner:boolean,lock=false){
    if(lock){await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[RBAC_GRAPH_LOCK_KEY]);await c.query('SELECT id FROM users WHERE id=$1 FOR SHARE',[actor]);}
    await this.sessions.requireFullSessionOnClient(c,token,actor);
    const role=(await c.query(`SELECT r.code FROM users u JOIN roles r ON r.id=u.role_id JOIN employees e ON e.user_id=u.id WHERE u.id=$1 AND u.status='ACTIVE' AND NOT u.must_change_password AND e.status='ACTIVE' ${lock?'FOR SHARE OF r,e':''}`,[actor])).rows[0]?.code;
    if(owner?role!=='OWNER':role!=='WAREHOUSE_STAFF')throw new ForbiddenException('Cần đúng vai trò Kho hoặc Chủ cửa hàng.');
    if(!owner)await this.sessions.requirePermissionOnClient(c,token,actor,'UC27');
  }
  access(actor:string,token:string|null){return this.tx.run(async c=>{
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.sessions.requireFullSessionOnClient(c,token,actor);
    const role=(await c.query("SELECT r.code FROM users u JOIN roles r ON r.id=u.role_id JOIN employees e ON e.user_id=u.id WHERE u.id=$1 AND u.status='ACTIVE' AND NOT u.must_change_password AND e.status='ACTIVE'",[actor])).rows[0]?.code;
    if(role==='WAREHOUSE_STAFF')await this.sessions.requirePermissionOnClient(c,token,actor,'UC27');
    return {canPropose:role==='WAREHOUSE_STAFF',canDecide:role==='OWNER'};
  });}
  private async readAuthority(c:PoolClient,actor:string,token:string|null){
    const owner=(await c.query('SELECT r.code FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=$1',[actor])).rows[0]?.code==='OWNER';
    await this.authorize(c,actor,token,owner);return owner;
  }
  queue(actor:string,token:string|null,page:number){return this.tx.run(async c=>{
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.readAuthority(c,actor,token);
    const where=`a.approval_type='RECEIPT_DISPOSITION' AND a.ref_type='goods_receipts' AND a.status IN ('SUBMITTED','APPROVED') AND NOT EXISTS(SELECT 1 FROM audit_logs l WHERE l.entity='approval_requests' AND l.entity_id=a.id AND l.action IN ('RECEIPT_DISPOSITION_EXECUTED','RECEIPT_DISPOSITION_SUPERSEDED'))`;
    const total=Number((await c.query(`SELECT count(*) FROM approval_requests a WHERE ${where}`)).rows[0].count);
    const requests=(await c.query(`SELECT a.id::text AS id,a.ref_id::text AS "receiptId",i.id::text AS "itemId",g.code AS receipt,p.sku,a.status,a.request_payload->>'kind' AS kind,a.request_payload->>'quantity' AS quantity
      FROM approval_requests a LEFT JOIN goods_receipts g ON g.id=a.ref_id LEFT JOIN goods_receipt_items i ON i.goods_receipt_id=g.id AND i.id::text=a.request_payload->>'itemId' LEFT JOIN products p ON p.id=i.product_id WHERE ${where} ORDER BY a.id DESC LIMIT 20 OFFSET $1`,[(page-1)*20])).rows;
    return {page,pageSize:20,total,requests};
  });}
  private async operation(actor:string,token:string|null,key:string,intent:unknown,owner:boolean,work:(c:PoolClient)=>Promise<Record<string,unknown>>){
    if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key))throw new BadRequestException('Cần khóa thao tác UUID.');
    const operationKey=`RECEIPT_DISPOSITION:${key.toLowerCase()}`,fingerprint=hash({actor,intent});
    return this.tx.run(async c=>{
      await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);await this.authorize(c,actor,token,owner,true);
      const previous=(await c.query("SELECT after_json FROM audit_logs WHERE action='RECEIPT_DISPOSITION_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1",[operationKey])).rows[0]?.after_json;
      if(previous){if(previous.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng với nội dung khác.');return previous.result;}
      const result=await work(c);await this.authorize(c,actor,token,owner);
      await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'RECEIPT_DISPOSITION_OPERATION','goods_receipts',$2,$3::jsonb)",[actor,result.receiptId,JSON.stringify({operationKey,fingerprint,result})]);return result;
    });
  }
  private async source(c:PoolClient,receiptId:string,itemId:string,lock=false){
    const hint=(await c.query('SELECT purchase_order_id,code FROM goods_receipts WHERE id=$1',[receiptId])).rows[0];if(!hint)throw new NotFoundException('Không tìm thấy phiếu nhận.');
    const po=(await c.query(`SELECT id::text AS id,code,supplier_id::text AS supplier,status,version,approved_at FROM purchase_orders WHERE id=$1 ${lock?'FOR UPDATE':''}`,[hint.purchase_order_id])).rows[0];
    const supplier=(await c.query('SELECT name FROM suppliers WHERE id=$1',[po?.supplier])).rows[0]?.name??null;
    await c.query(`SELECT id FROM goods_receipts WHERE id=$1 ${lock?'FOR UPDATE':''}`,[receiptId]);
    const item=(await c.query(`SELECT l.id::text AS id,l.product_id::text AS product,l.received_qty AS received,l.accepted_qty AS accepted,l.rejected_qty AS rejected,l.pending_qc_qty AS pending,l.actual_unit_cost::text AS cost,
      i.purchase_order_id::text AS po,i.product_id::text AS po_product,i.unit_cost::text AS po_cost FROM goods_receipt_items l LEFT JOIN purchase_order_items i ON i.id=l.purchase_order_item_id WHERE l.id=$1 AND l.goods_receipt_id=$2 ${lock?'FOR UPDATE OF l':''}`,[itemId,receiptId])).rows[0];
    if(!item)throw new NotFoundException('Không tìm thấy dòng nhận.');
    const product=(await c.query(`SELECT product_kind AS kind,sku,name FROM products WHERE id=$1 ${lock?'FOR SHARE':''}`,[item.product])).rows[0];
    const stock=(await c.query(`SELECT quantity_on_hand AS physical,reserved_quantity AS reserved,quarantine_quantity AS quarantine,average_unit_cost::text AS average,version FROM inventories WHERE product_id=$1 ${lock?'FOR UPDATE':''}`,[item.product])).rows[0];
    const ledger=(await c.query('SELECT COALESCE(sum(signed_qty),0)::text AS balance,count(*)::text AS entries,max(id)::text AS last FROM stock_movements WHERE product_id=$1',[item.product])).rows[0];
    const serialTotals=(await c.query(`SELECT count(*) FILTER(WHERE status IN ('AVAILABLE','RESERVED','QC_PENDING','RETURN_QC','UNSELLABLE'))::int AS physical,count(*) FILTER(WHERE status IN ('QC_PENDING','RETURN_QC','UNSELLABLE'))::int AS quarantine FROM vehicle_units WHERE product_id=$1`,[item.product])).rows[0];
    const units=(await c.query(`SELECT v.id::text AS id,v.frame_number AS frame,v.status,v.actual_cost::text AS cost,v.reserved_order_id::text AS reserved,
      (SELECT m.movement_type FROM stock_movements m WHERE m.vehicle_unit_id=v.id ORDER BY m.id DESC LIMIT 1) AS latest FROM vehicle_units v WHERE v.goods_receipt_item_id=$1 AND v.product_id=$2 ORDER BY v.id ${lock?'FOR UPDATE OF v':''}`,[itemId,item.product])).rows;
    const removed=(await c.query("SELECT COALESCE(-sum(signed_qty),0)::int AS quantity,bool_and(signed_qty<0) AS valid FROM stock_movements WHERE source_type='RECEIPT_DISPOSITION' AND source_id=$1 AND source_line_id=$2",[receiptId,itemId])).rows[0];
    const incoming=(await c.query("SELECT COALESCE(sum(signed_qty),0)::int AS quantity,bool_and(unit_cost=$3::numeric AND product_id=$4) AS valid FROM stock_movements WHERE source_type='GOODS_RECEIPT' AND source_id=$1 AND source_line_id=$2",[receiptId,itemId,item.cost,item.product])).rows[0];
    const debt=(await c.query(`SELECT EXISTS(SELECT 1 FROM debts WHERE source_type='PURCHASE_ORDER' AND source_id=$1) OR EXISTS(
      SELECT 1 FROM debts WHERE source_type='GOODS_RECEIPT' AND source_id=$2 AND (party_type<>'SUPPLIER' OR supplier_id IS DISTINCT FROM $3::bigint OR total_amount>(SELECT sum(accepted_qty*actual_unit_cost) FROM goods_receipt_items WHERE goods_receipt_id=$2) OR paid_amount>total_amount)) AS blocked`,[po?.id,receiptId,po?.supplier])).rows[0];
    const blockers:string[]=[];
    if(!po||!po.supplier||!supplier||!po.approved_at||!['PARTIALLY_RECEIVED','RECEIVED'].includes(po.status)||item.po!==po.id||item.po_product!==item.product||item.cost===null||item.cost!==item.po_cost||incoming.quantity!==item.received||!incoming.valid||item.accepted+item.rejected+item.pending!==item.received)blockers.push('SOURCE_RECONCILIATION_REQUIRED');
    if(debt.blocked)blockers.push('LIABILITY_RECONCILIATION_REQUIRED');
    if(removed.quantity<0||removed.quantity>item.rejected||removed.valid===false)blockers.push('DISPOSITION_LEDGER_INVALID');
    if(!stock||stock.version>=2147483647||stock.physical<stock.reserved+stock.quarantine||stock.quarantine<0)blockers.push('STOCK_RECONCILIATION_REQUIRED');
    if(stock&&(BigInt(ledger.balance)!==BigInt(stock.physical)||(product.kind==='VEHICLE'&&(serialTotals.physical!==stock.physical||serialTotals.quarantine!==stock.quarantine))))blockers.push('STOCK_LEDGER_RECONCILIATION_REQUIRED');
    const eligibleUnits=units.filter(u=>u.status==='UNSELLABLE'&&u.reserved===null&&u.cost===item.cost&&u.latest==='PURCHASE_RECEIPT');
    const remaining=item.rejected-removed.quantity;
    if(product.kind==='VEHICLE'&&eligibleUnits.length!==remaining)blockers.push('SERIAL_RECONCILIATION_REQUIRED');
    const snapshot=hash({po,item,product,supplier,receiptCode:hint.code,stock,units,removed,debt,ledger,serialTotals});
    return {receiptId,itemId,po,item,stock,product,supplier,receiptCode:hint.code,kind:product.kind,eligibleUnits,remaining,snapshot,blockers};
  }
  inspect(receiptId:string,itemId:string,actor:string,token:string|null){return this.tx.run(async c=>{
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.readAuthority(c,actor,token);
    const s=await this.source(c,receiptId,itemId);
    const requests=(await c.query(`SELECT a.id::text AS id,a.status,a.requested_version AS version,a.requested_by::text AS "requestedBy",a.approver_id::text AS "approverId",a.reason,a.request_payload AS package,
      EXISTS(SELECT 1 FROM audit_logs l WHERE l.action='RECEIPT_DISPOSITION_EXECUTED' AND l.entity='approval_requests' AND l.entity_id=a.id) AS executed,
      EXISTS(SELECT 1 FROM audit_logs l WHERE l.action='RECEIPT_DISPOSITION_SUPERSEDED' AND l.entity='approval_requests' AND l.entity_id=a.id) AS superseded FROM approval_requests a WHERE a.approval_type='RECEIPT_DISPOSITION' AND a.ref_type='goods_receipts' AND a.ref_id=$1 AND a.request_payload->>'itemId'=$2 ORDER BY a.id DESC LIMIT 20`,[receiptId,itemId])).rows;
    return {receiptId,itemId,receipt:s.receiptCode,purchaseOrder:s.po?.code,sku:s.product.sku,name:s.product.name,supplier:s.supplier,kind:s.kind,remaining:s.remaining,snapshot:s.snapshot,blockers:s.blockers,units:s.eligibleUnits.map(u=>({id:u.id,frame:u.frame})),requests:requests.map(r=>({...r,sourceChanged:r.package?.snapshot!==s.snapshot}))};
  });}
  propose(receiptId:string,input:ProposeReceiptDispositionDto,key:string,actor:string,token:string|null){
    purchaseId(input.itemId);const reason=text(input.reason),unitIds=input.unitIds.map(purchaseId).sort((a,b)=>BigInt(a)<BigInt(b)?-1:1);
    if(new Set(unitIds).size!==unitIds.length)throw new BadRequestException('Số khung trùng.');
    const intent={action:'PROPOSE',receiptId,...input,reason,unitIds};
    return this.operation(actor,token,key,intent,false,async c=>{
      const s=await this.source(c,receiptId,input.itemId,true);
      if(s.blockers.length||s.snapshot!==input.expectedSnapshot||input.quantity>s.remaining||s.stock.quarantine<input.quantity)throw new ConflictException('Nguồn QC, công nợ hoặc tồn kho cần tải lại/đối soát.');
      if(s.kind==='VEHICLE'?unitIds.length!==input.quantity||unitIds.some(id=>!s.eligibleUnits.some(u=>u.id===id)):unitIds.length!==0)throw new ConflictException('Lựa chọn serial không khớp hàng bị loại.');
      if((await c.query(`SELECT a.id FROM approval_requests a WHERE a.approval_type='RECEIPT_DISPOSITION' AND a.ref_id=$1 AND a.ref_type='goods_receipts' AND a.request_payload->>'itemId'=$2 AND (a.status='SUBMITTED' OR (a.status='APPROVED' AND NOT EXISTS(SELECT 1 FROM audit_logs l WHERE l.action IN ('RECEIPT_DISPOSITION_EXECUTED','RECEIPT_DISPOSITION_SUPERSEDED') AND l.entity='approval_requests' AND l.entity_id=a.id)))`,[receiptId,input.itemId])).rowCount)throw new ConflictException('Dòng hàng đã có đề nghị chưa hoàn tất.');
      const target={receipt:s.receiptCode,purchaseOrder:s.po.code,supplier:s.supplier,sku:s.product.sku,name:s.product.name,unitCost:s.item.cost,frames:s.eligibleUnits.filter(u=>unitIds.includes(u.id)).map(u=>({id:u.id,frame:u.frame}))};
      const frozen={receiptId,itemId:input.itemId,kind:input.kind,quantity:input.quantity,unitIds,reason,snapshot:s.snapshot,authority:'OWNER',target};
      const id=await this.requests.create(c,receiptId,actor,frozen,reason);
      const header=(await c.query('SELECT created_at::text AS created,expires_at::text AS expires,requested_version AS version FROM approval_requests WHERE id=$1',[id])).rows[0];
      await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'RECEIPT_DISPOSITION_PROPOSED','approval_requests',$2,$3::jsonb)",[actor,id,JSON.stringify({id,receiptId,requestedBy:actor,package:frozen,header})]);
      return {id,receiptId,status:'SUBMITTED',version:1};
    });
  }
  private async request(c:PoolClient,receiptId:string,id:string){
    const r=(await c.query("SELECT *,created_at::text AS proof_created,expires_at::text AS proof_expires FROM approval_requests WHERE id=$1 AND approval_type='RECEIPT_DISPOSITION' AND ref_type='goods_receipts' AND ref_id=$2 FOR UPDATE",[id,receiptId])).rows[0];
    if(!r)throw new NotFoundException('Không tìm thấy đề nghị.');
    const proof=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='RECEIPT_DISPOSITION_PROPOSED' AND entity='approval_requests' AND entity_id=$1 ORDER BY id LIMIT 1",[id])).rows[0];
    if(!proof||proof.actor!==String(r.requested_by)||proof.after_json.requestedBy!==String(r.requested_by)||proof.after_json.id!==id||proof.after_json.receiptId!==receiptId||hash(proof.after_json.package)!==hash(r.request_payload)||hash(proof.after_json.header)!==hash({created:r.proof_created,expires:r.proof_expires,version:r.requested_version})||r.requested_amount!==null||(r.status==='SUBMITTED'&&(r.approver_id!==null||r.decided_at!==null||r.reason!==r.request_payload.reason)))throw new ConflictException('Thiếu bằng chứng đề nghị gốc.');
    return r;
  }
  decide(receiptId:string,id:string,input:DecideReceiptDispositionDto,key:string,actor:string,token:string|null){
    const reason=text(input.reason);return this.operation(actor,token,key,{action:'DECIDE',receiptId,id,...input,reason},true,async c=>{
      const hint=(await c.query('SELECT request_payload FROM approval_requests WHERE id=$1',[id])).rows[0]?.request_payload;if(!hint)throw new NotFoundException();
      const s=await this.source(c,receiptId,purchaseId(hint.itemId),true),r=await this.request(c,receiptId,id);
      if(String(r.requested_by)===actor)throw new ForbiddenException('Không được tự duyệt.');
      if(r.status!=='SUBMITTED'||r.requested_version!==input.expectedVersion||r.requested_version>=2147483647)throw new ConflictException('Đề nghị đã đổi hoặc đã có quyết định.');
      if(input.decision==='APPROVED'&&(s.blockers.length||s.snapshot!==r.request_payload.snapshot||r.expires_at&&new Date(r.expires_at).getTime()<=Date.now()))throw new ConflictException('Nguồn đã đổi; từ chối và lập đề nghị mới.');
      await this.requests.decide(c,id,actor,input.decision,reason);
      const decision=(await c.query('SELECT decided_at::text AS at FROM approval_requests WHERE id=$1',[id])).rows[0].at;
      await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'RECEIPT_DISPOSITION_DECIDED','approval_requests',$2,$3::jsonb)",[actor,id,JSON.stringify({id,receiptId,decision:input.decision,reason,at:decision,requestedBy:String(r.requested_by),packageHash:hash(r.request_payload)})]);
      return {id,receiptId,status:input.decision,version:r.requested_version};
    });
  }
  execute(receiptId:string,id:string,input:ExecuteReceiptDispositionDto,key:string,actor:string,token:string|null){
    const execution={reference:text(input.reference,160),reason:text(input.reason),evidenceUrl:input.evidenceUrl.trim()};
    try{const url=new URL(execution.evidenceUrl);if(url.protocol!=='https:'||url.username||url.password||execution.evidenceUrl.length>1000)throw new Error();}catch{throw new BadRequestException('Cần URL HTTPS không chứa thông tin đăng nhập.');}
    return this.operation(actor,token,key,{action:'EXECUTE',receiptId,id,...execution},false,async c=>{
      const hint=(await c.query('SELECT request_payload FROM approval_requests WHERE id=$1',[id])).rows[0]?.request_payload;if(!hint)throw new NotFoundException();
      const s=await this.source(c,receiptId,purchaseId(hint.itemId),true),r=await this.request(c,receiptId,id);
      const done=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='RECEIPT_DISPOSITION_EXECUTED' AND entity='approval_requests' AND entity_id=$1 ORDER BY id LIMIT 1",[id])).rows[0];
      const decision=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='RECEIPT_DISPOSITION_DECIDED' AND entity='approval_requests' AND entity_id=$1 ORDER BY id LIMIT 1",[id])).rows[0];
      const actualDecision=(await c.query('SELECT decided_at::text AS at FROM approval_requests WHERE id=$1',[id])).rows[0].at;
      if(r.status!=='APPROVED'||!decision||decision.actor!==String(r.approver_id)||String(r.approver_id)===String(r.requested_by)||decision.after_json.id!==id||decision.after_json.receiptId!==receiptId||decision.after_json.requestedBy!==String(r.requested_by)||decision.after_json.decision!=='APPROVED'||decision.after_json.reason!==r.reason||decision.after_json.at!==actualDecision||decision.after_json.packageHash!==hash(r.request_payload))throw new ConflictException('Thiếu bằng chứng duyệt độc lập.');
      if(done){if(done.actor!==actor||hash(done.after_json.execution)!==hash(execution)||done.after_json.packageHash!==hash(r.request_payload)||hash(done.after_json.result)!==hash({id,receiptId,status:'EXECUTED',quantity:r.request_payload.quantity,kind:r.request_payload.kind}))throw new ConflictException('Không thể thay đổi lần thực hiện đã ghi.');return done.after_json.result;}
      if((await c.query("SELECT id FROM audit_logs WHERE action='RECEIPT_DISPOSITION_SUPERSEDED' AND entity='approval_requests' AND entity_id=$1",[id])).rowCount)throw new ConflictException('Owner đã dừng đề nghị chưa thực hiện này.');
      if(s.blockers.length||s.snapshot!==r.request_payload.snapshot||r.request_payload.quantity>s.remaining)throw new ConflictException('Nguồn đã đổi; không được xuất hàng.');
      const p=r.request_payload;
      if(p.unitIds.some((unit:string)=>!s.eligibleUnits.some(u=>u.id===unit)))throw new ConflictException('Serial đã đổi.');
      await this.inventory.removeRejected(c,{receiptId,itemId:s.itemId,requestId:id,productId:s.item.product,quantity:p.quantity,unitIds:p.unitIds,kind:p.kind,cost:s.item.cost,expectedVersion:s.stock.version,actor});
      const result={id,receiptId,status:'EXECUTED',quantity:p.quantity,kind:p.kind};
      await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'RECEIPT_DISPOSITION_EXECUTED','approval_requests',$2,$3::jsonb)",[actor,id,JSON.stringify({execution,result,packageHash:hash(p)})]);return result;
    });
  }
  supersede(receiptId:string,id:string,input:SupersedeReceiptDispositionDto,key:string,actor:string,token:string|null){
    const reason=text(input.reason);return this.operation(actor,token,key,{action:'SUPERSEDE',receiptId,id,expectedVersion:input.expectedVersion,reason},true,async c=>{
      const hint=(await c.query('SELECT request_payload FROM approval_requests WHERE id=$1',[id])).rows[0]?.request_payload;if(!hint)throw new NotFoundException();
      await this.source(c,receiptId,purchaseId(hint.itemId),true);const r=await this.request(c,receiptId,id);
      if(String(r.requested_by)===actor)throw new ForbiddenException('Owner phải độc lập với người đề nghị.');
      if(r.status!=='APPROVED'||r.requested_version!==input.expectedVersion)throw new ConflictException('Chỉ dừng đề nghị đã duyệt đúng phiên bản và chưa thực hiện.');
      const decision=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='RECEIPT_DISPOSITION_DECIDED' AND entity='approval_requests' AND entity_id=$1 ORDER BY id LIMIT 1",[id])).rows[0];
      const at=(await c.query('SELECT decided_at::text AS at FROM approval_requests WHERE id=$1',[id])).rows[0].at;
      if(!decision||decision.actor!==String(r.approver_id)||String(r.approver_id)===String(r.requested_by)||decision.after_json.id!==id||decision.after_json.receiptId!==receiptId||decision.after_json.requestedBy!==String(r.requested_by)||decision.after_json.decision!=='APPROVED'||decision.after_json.reason!==r.reason||decision.after_json.at!==at||decision.after_json.packageHash!==hash(r.request_payload))throw new ConflictException('Thiếu bằng chứng duyệt gốc; không sửa lịch sử.');
      if((await c.query("SELECT id FROM audit_logs WHERE action='RECEIPT_DISPOSITION_EXECUTED' AND entity='approval_requests' AND entity_id=$1",[id])).rowCount)throw new ConflictException('Đã thực hiện; không được đảo xuất kho bằng cách dừng đề nghị.');
      const prior=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='RECEIPT_DISPOSITION_SUPERSEDED' AND entity='approval_requests' AND entity_id=$1 ORDER BY id LIMIT 1",[id])).rows[0];
      if(prior){if(prior.actor!==actor||prior.after_json.reason!==reason||prior.after_json.packageHash!==hash(r.request_payload))throw new ConflictException('Không được thay đổi quyết định dừng đã ghi.');return prior.after_json.result;}
      const result={id,receiptId,status:'SUPERSEDED',version:r.requested_version};
      await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES($1,'RECEIPT_DISPOSITION_SUPERSEDED','approval_requests',$2,$3::jsonb)",[actor,id,JSON.stringify({reason,packageHash:hash(r.request_payload),result})]);return result;
    });
  }
}
