import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { CreatePurchaseOrderDto,EditDraftPurchaseOrderDto,RecordSupplierSendDto } from './procurement.dto';
import { PurchaseApprovalRequestsService } from '../approvals/purchase-approval-requests.service';
import { PurchaseBudgetService } from '../settings/purchase-budget.service';
import { PurchaseOrderApprovalStateService } from './purchase-order-approval-state.service';
import { SessionService } from '../auth/session.service';
import { RBAC_GRAPH_LOCK_KEY } from '../rbac/rbac.service';
import { normalizeDraftCancellation } from './purchase-draft-policy';

const MAX_MONEY = 999999999999999999n;
function cents(value: string) { const [whole, fraction = ''] = value.split('.'); return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')); }
function money(value: bigint) { return `${value / 100n}.${(value % 100n).toString().padStart(2, '0')}`; }
export function purchaseId(value: string) {
  if (!/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n) throw new BadRequestException('ID không hợp lệ.');
  return value;
}

@Injectable()
export class ProcurementService {
  constructor(private readonly db: DatabaseService, private readonly tx: TransactionService,
    private readonly approvals: PurchaseApprovalRequestsService,private readonly budgets:PurchaseBudgetService,
    private readonly approvalState:PurchaseOrderApprovalStateService, private readonly sessions: SessionService) {}

  async options(productQuery: string, supplierQuery: string) {
    const [products, suppliers, setting] = await Promise.all([
      this.db.query(`SELECT id::text AS id,sku,name FROM products WHERE status='ACTIVE'
        AND (strpos(lower(sku),lower($1))>0 OR strpos(lower(name),lower($1))>0) ORDER BY products.id DESC LIMIT 20`, [productQuery]),
      this.db.query(`SELECT id::text AS id,name FROM suppliers WHERE status='ACTIVE'
        AND strpos(lower(code||' '||name),lower($1))>0 ORDER BY name,suppliers.id LIMIT 20`, [supplierQuery]),
      this.db.query("SELECT setting_value FROM system_settings WHERE setting_key='MANAGER_PO_LIMIT'"),
    ]);
    return {products: products.rows, suppliers: suppliers.rows, managerLimit: setting.rows[0]?.setting_value ?? null};
  }

  async list(page: number, status: string) {
    const result = await this.db.query(`WITH filtered AS (
      SELECT po.id,po.code,po.status,po.total_amount,po.version,po.created_at,s.name AS supplier
      FROM purchase_orders po JOIN suppliers s ON s.id=po.supplier_id WHERE ($1::text='' OR po.status=$1)
    ) SELECT count(*)::int AS total,COALESCE((SELECT json_agg(row ORDER BY row.id::bigint DESC) FROM (
      SELECT id::text AS id,code,status,total_amount::text AS total,version,created_at AS "createdAt",supplier
      FROM filtered ORDER BY filtered.id DESC LIMIT 20 OFFSET $2
    ) row),'[]'::json) AS orders FROM filtered`, [status, (page - 1) * 20]);
    return {...result.rows[0], page, pageSize: 20};
  }

  async detail(id: string) {
    const result = await this.db.query(`SELECT po.id::text AS id,po.code,po.status,po.version,
      po.total_amount::text AS total,po.supplier_id::text AS "supplierId",s.name AS supplier,
      po.approved_at AS "approvedAt",po.created_at AS "createdAt",
      COALESCE((SELECT json_agg(row ORDER BY row.id::bigint) FROM (
        SELECT i.id::text AS id,i.product_id::text AS "productId",p.sku,p.name,
          i.quantity_ordered AS quantity,i.quantity_received AS received,i.unit_cost::text AS "unitCost",
          (i.unit_cost*i.quantity_ordered)::text AS total FROM purchase_order_items i
          JOIN products p ON p.id=i.product_id WHERE i.purchase_order_id=po.id
      ) row),'[]'::json) AS lines,
      (SELECT json_build_object('id',a.id::text,'status',a.status,'requestedVersion',a.requested_version,
        'approvalUseCase',a.request_payload->>'approvalUseCase') FROM approval_requests a
        WHERE a.approval_type='PURCHASE_ORDER' AND a.ref_type='purchase_orders' AND a.ref_id=po.id
        ORDER BY a.id DESC LIMIT 1) AS approval,
      (SELECT json_build_object('kind',CASE WHEN log.after_json->'payload'->>'action'='CANCEL_DRAFT' THEN 'DRAFT' ELSE 'APPROVED' END,
        'reason',log.after_json->'payload'->>'reason','actorId',log.user_id::text,'recordedAt',log.occurred_at)
        FROM audit_logs log WHERE po.status='CANCELED' AND log.action='PROCUREMENT_OPERATION' AND log.entity='purchase_orders'
          AND log.after_json->'payload'->>'action' IN ('CANCEL_DRAFT','CANCEL_APPROVED')
          AND log.after_json->'payload'->>'id'=po.id::text
          AND log.after_json->'payload'->>'expectedVersion'=(po.version-1)::text
          AND log.after_json->'result'->>'id'=po.id::text AND log.after_json->'result'->>'status'='CANCELED'
          AND log.after_json->'result'->>'version'=po.version::text AND log.user_id IS NOT NULL
          AND json_typeof(log.after_json->'payload'->'reason')='string'
          AND char_length(log.after_json->'payload'->>'reason') BETWEEN 5 AND 1000
        ORDER BY log.id DESC LIMIT 1) AS cancellation,
      (SELECT log.after_json->'result'->'transmission' FROM audit_logs log
        WHERE log.action='PROCUREMENT_OPERATION' AND log.after_json->'payload'->>'action'='RECORD_SUPPLIER_SEND'
          AND log.after_json->'result'->>'id'=po.id::text ORDER BY log.id DESC LIMIT 1) AS transmission
      FROM purchase_orders po JOIN suppliers s ON s.id=po.supplier_id WHERE po.id=$1`, [id]);
    if (!result.rows[0]) throw new NotFoundException('Không tìm thấy đơn nhập.');
    return result.rows[0];
  }

  private async operation(key: string, actor: string, payload: unknown, work: (client: PoolClient) => Promise<unknown>, authorize?: (client: PoolClient) => Promise<void>) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    const operationKey = `UC31:${key.toLowerCase()}`;
    const fingerprint = createHash('sha256').update(JSON.stringify({actor, payload})).digest('hex');
    return this.tx.run(async client => {
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [operationKey]);
      if (authorize) await authorize(client);
      const prior = (await client.query<{data: {fingerprint: string; result: unknown}}>(`SELECT after_json AS data FROM audit_logs
        WHERE action='PROCUREMENT_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1`, [operationKey])).rows[0];
      if (prior) {
        if (prior.data.fingerprint !== fingerprint) throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');
        return prior.data.result;
      }
      if (!(await client.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE", [actor])).rowCount) throw new ConflictException('Nhân viên chưa hợp lệ.');
      const result = await work(client);
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,after_json)
        VALUES ($1,'PROCUREMENT_OPERATION','purchase_orders',$2::jsonb)`, [actor, JSON.stringify({operationKey, fingerprint, result, payload})]);
      return result;
    });
  }

  async create(input: CreatePurchaseOrderDto, key: string, actor: string) {
    purchaseId(input.supplierId);
    const lines = input.lines.map(line => ({...line, productId: purchaseId(line.productId), unitCost: money(cents(line.unitCost))}))
      .sort((a, b) => BigInt(a.productId) < BigInt(b.productId) ? -1 : 1);
    if (new Set(lines.map(line => line.productId)).size !== lines.length) throw new BadRequestException('Mỗi SKU chỉ được có một dòng.');
    const total = lines.reduce((sum, line) => sum + cents(line.unitCost) * BigInt(line.quantity), 0n);
    if (total > MAX_MONEY) throw new BadRequestException('Tổng tiền vượt giới hạn lưu trữ.');
    return this.operation(key, actor, {action: 'CREATE', supplierId: input.supplierId, lines}, async client => {
      if (!(await client.query("SELECT id FROM suppliers WHERE id=$1 AND status='ACTIVE' FOR SHARE", [input.supplierId])).rowCount) throw new ConflictException('Nhà cung cấp không còn hoạt động.');
      const products = await client.query("SELECT id FROM products WHERE id=ANY($1::bigint[]) AND status='ACTIVE' ORDER BY id FOR SHARE", [lines.map(line => line.productId)]);
      if (products.rowCount !== lines.length) throw new ConflictException('Có sản phẩm không còn hoạt động hoặc không tồn tại.');
      let order: {id: string; code: string} | undefined;
      for (let attempt = 0; attempt < 100 && !order; attempt++) {
        const id = (await client.query<{id: string}>("SELECT nextval(pg_get_serial_sequence('purchase_orders','id'))::text AS id")).rows[0].id;
        order = (await client.query<{id: string; code: string}>(`INSERT INTO purchase_orders(id,code,supplier_id,created_by,status,total_amount)
          VALUES ($1,$2,$3,$4,'DRAFT',$5) ON CONFLICT DO NOTHING RETURNING id,code`, [id, `PO${id}`, input.supplierId, actor, money(total)])).rows[0];
      }
      if (!order) throw new ConflictException('Không thể cấp mã đơn nhập, cần kiểm tra dữ liệu mã hiện có.');
      for (const line of lines) await client.query(`INSERT INTO purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_cost)
        VALUES ($1,$2,$3,$4)`, [order.id, line.productId, line.quantity, line.unitCost]);
      return {id: order.id, code: order.code, status: 'DRAFT', version: 1, total: money(total)};
    });
  }

  async submit(id: string, expectedVersion: number, key: string, actor: string) {
    return this.operation(key, actor, {action: 'SUBMIT', id, expectedVersion}, async client => {
      const po = (await client.query<{supplier_id: string; status: string; version: number; total_amount: string}>(
        'SELECT supplier_id,status,version,total_amount FROM purchase_orders WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!po) throw new NotFoundException('Không tìm thấy đơn nhập.');
      if (po.status !== 'DRAFT' || po.version !== expectedVersion) throw new ConflictException('Đơn không còn là bản nháp hoặc phiên bản đã thay đổi.');
      const supplier = (await client.query<{id: string; name: string}>("SELECT id,name FROM suppliers WHERE id=$1 AND status='ACTIVE' FOR SHARE", [po.supplier_id])).rows[0];
      if (!supplier) throw new ConflictException('Nhà cung cấp không còn hoạt động.');
      const lines = await client.query<{product_id: string; quantity_ordered: number; quantity_received: number; unit_cost: string; sku: string; name: string; status: string}>(`
        SELECT i.*,p.sku,p.name,p.status FROM purchase_order_items i JOIN products p ON p.id=i.product_id
        WHERE i.purchase_order_id=$1 ORDER BY i.product_id FOR SHARE OF i,p`, [id]);
      if (!lines.rows.length || lines.rows.some(line => line.status !== 'ACTIVE' || line.quantity_received !== 0)) throw new ConflictException('Dòng hàng không còn hợp lệ để trình duyệt.');
      const total = lines.rows.reduce((sum, line) => sum + cents(line.unit_cost) * BigInt(line.quantity_ordered), 0n);
      if (total !== cents(po.total_amount) || total > MAX_MONEY || new Set(lines.rows.map(line => line.product_id)).size !== lines.rows.length) throw new ConflictException('Tổng tiền hoặc dòng hàng không nhất quán.');
      const version = po.version + 1;
      const approval = await this.approvals.create(client, {id, actor, total: money(total), version, supplier,
        lines: lines.rows.map(line => ({productId: line.product_id, sku: line.sku, name: line.name, quantity: line.quantity_ordered, unitCost: line.unit_cost}))});
      await client.query("UPDATE purchase_orders SET status='SUBMITTED',version=$2 WHERE id=$1", [id, version]);
      return {id, status: 'SUBMITTED', version, total: money(total), ...approval};
    });
  }

  async cancelDraft(id: string, expectedVersion: number, reason: string, key: string, actor: string, token: string | null) {
    purchaseId(id);
    ({expectedVersion, reason} = normalizeDraftCancellation(expectedVersion, reason));
    return this.operation(key, actor, {action: 'CANCEL_DRAFT', id, expectedVersion, reason}, async client => {
      const po = (await client.query<{status: string; version: number; approved_at: Date | null; total_amount: string}>(
        'SELECT status,version,approved_at,total_amount FROM purchase_orders WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!po) throw new NotFoundException('Không tìm thấy đơn nhập.');
      if (po.status !== 'DRAFT' || po.version !== expectedVersion || po.approved_at || po.version >= 2147483647) {
        throw new ConflictException('Đơn không còn là bản nháp hợp lệ hoặc phiên bản đã thay đổi.');
      }
      // A draft has no approval/commitment or downstream obligation to release.
      // Inconsistent legacy references stay blocked; never erase or reverse them.
      const blocked = await client.query(`SELECT 1 WHERE
        EXISTS(SELECT 1 FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1)
        OR EXISTS(SELECT 1 FROM purchase_order_items WHERE purchase_order_id=$1 AND quantity_received<>0)
        OR EXISTS(SELECT 1 FROM goods_receipts WHERE purchase_order_id=$1)
        OR EXISTS(SELECT 1 FROM shipments WHERE purchase_order_id=$1)
        OR EXISTS(SELECT 1 FROM debts WHERE source_type='PURCHASE_ORDER' AND source_id=$1)
        OR EXISTS(SELECT 1 FROM cash_transactions WHERE source_type='PURCHASE_ORDER' AND source_id=$1)
        OR EXISTS(SELECT 1 FROM stock_movements WHERE source_type='PURCHASE_ORDER' AND source_id=$1)`, [id]);
      if (blocked.rowCount) throw new ConflictException('Bản nháp có chứng từ liên quan, cần đối soát trước khi hủy.');
      // The PO lock may have waited past natural session expiry. Recheck on the
      // caller's live clock immediately before the write, under held locks.
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC31');
      await client.query("UPDATE purchase_orders SET status='CANCELED',version=version+1 WHERE id=$1", [id]);
      return {id, status: 'CANCELED', version: po.version + 1, total: po.total_amount};
    }, async client => {
      await client.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))', [RBAC_GRAPH_LOCK_KEY]);
      await client.query('SELECT id FROM users WHERE id=$1 FOR SHARE', [actor]);
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC31');
      if (!(await client.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE", [actor])).rowCount) {
        throw new ConflictException('Nhân viên chưa hợp lệ.');
      }
    });
  }

  async editDraft(id: string, input: EditDraftPurchaseOrderDto, key: string, actor: string, token: string | null) {
    purchaseId(id); purchaseId(input.supplierId);
    const {expectedVersion, reason} = normalizeDraftCancellation(input.expectedVersion, input.reason);
    const lines = input.lines.map(line => ({productId: purchaseId(line.productId), quantity: line.quantity, unitCost: money(cents(line.unitCost))}))
      .sort((a,b) => BigInt(a.productId) < BigInt(b.productId) ? -1 : 1);
    if (new Set(lines.map(line => line.productId)).size !== lines.length) throw new BadRequestException('Mỗi SKU chỉ được có một dòng.');
    const total = lines.reduce((sum,line) => sum + cents(line.unitCost) * BigInt(line.quantity), 0n);
    if (total > MAX_MONEY) throw new BadRequestException('Tổng tiền vượt giới hạn lưu trữ.');
    return this.operation(key, actor, {action:'EDIT_DRAFT', id, expectedVersion, reason, supplierId:input.supplierId, lines}, async client => {
      const po = (await client.query<{supplier_id:string;status:string;version:number;approved_at:Date|null;total_amount:string}>(
        'SELECT supplier_id,status,version,approved_at,total_amount FROM purchase_orders WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if (!po) throw new NotFoundException('Không tìm thấy đơn nhập.');
      if (po.status !== 'DRAFT' || po.version !== expectedVersion || po.approved_at || po.version >= 2147483647) throw new ConflictException('Đơn không còn là bản nháp hợp lệ hoặc phiên bản đã thay đổi.');
      const oldLines = (await client.query<{id:string;product_id:string;quantity_ordered:number;quantity_received:number;unit_cost:string}>(
        'SELECT id,product_id,quantity_ordered,quantity_received,unit_cost FROM purchase_order_items WHERE purchase_order_id=$1 ORDER BY purchase_order_items.id FOR UPDATE',[id])).rows;
      const blocked = await client.query(`SELECT 1 WHERE
        EXISTS(SELECT 1 FROM approval_requests WHERE ref_type='purchase_orders' AND ref_id=$1)
        OR EXISTS(SELECT 1 FROM goods_receipts WHERE purchase_order_id=$1)
        OR EXISTS(SELECT 1 FROM goods_receipt_items g JOIN purchase_order_items i ON i.id=g.purchase_order_item_id WHERE i.purchase_order_id=$1)
        OR EXISTS(SELECT 1 FROM shipments WHERE purchase_order_id=$1)
        OR EXISTS(SELECT 1 FROM debts WHERE source_type='PURCHASE_ORDER' AND source_id=$1)
        OR EXISTS(SELECT 1 FROM cash_transactions WHERE source_type='PURCHASE_ORDER' AND source_id=$1)
        OR EXISTS(SELECT 1 FROM stock_movements WHERE source_type='PURCHASE_ORDER' AND source_id=$1)`,[id]);
      if (blocked.rowCount || !oldLines.length || oldLines.some(line=>line.quantity_received!==0) ||
        new Set(oldLines.map(line=>line.product_id)).size !== oldLines.length ||
        oldLines.reduce((sum,line)=>sum+cents(line.unit_cost)*BigInt(line.quantity_ordered),0n)!==cents(po.total_amount)) {
        throw new ConflictException('Bản nháp có chứng từ hoặc dữ liệu cần đối soát trước khi sửa.');
      }
      if (!(await client.query("SELECT id FROM suppliers WHERE id=$1 AND status='ACTIVE' FOR SHARE",[input.supplierId])).rowCount) throw new ConflictException('Nhà cung cấp không còn hoạt động.');
      const products = await client.query("SELECT id FROM products WHERE id=ANY($1::bigint[]) AND status='ACTIVE' ORDER BY products.id FOR SHARE",[lines.map(line=>line.productId)]);
      if (products.rowCount !== lines.length) throw new ConflictException('Có sản phẩm không còn hoạt động hoặc không tồn tại.');
      await this.sessions.requirePermissionOnClient(client, token, actor, 'UC31');
      // Retain IDs of kept draft lines. Removed mutable draft lines are frozen
      // in the separate immutable edit evidence before removal, never in an approval.
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,before_json,after_json) VALUES($1,'PURCHASE_DRAFT_EDIT','purchase_orders',$2::json,$3::json)`,
        [actor,JSON.stringify({id,supplierId:po.supplier_id,version:po.version,total:po.total_amount,lines:oldLines}),
          JSON.stringify({id,supplierId:input.supplierId,version:po.version+1,total:money(total),reason,lines})]);
      const retained = lines.map(line=>line.productId);
      await client.query('DELETE FROM purchase_order_items WHERE purchase_order_id=$1 AND NOT(product_id=ANY($2::bigint[]))',[id,retained]);
      for (const line of lines) {
        const old = oldLines.find(row=>row.product_id===line.productId);
        if (old) await client.query('UPDATE purchase_order_items SET quantity_ordered=$2,unit_cost=$3 WHERE id=$1',[old.id,line.quantity,line.unitCost]);
        else await client.query('INSERT INTO purchase_order_items(purchase_order_id,product_id,quantity_ordered,unit_cost) VALUES($1,$2,$3,$4)',[id,line.productId,line.quantity,line.unitCost]);
      }
      await client.query('UPDATE purchase_orders SET supplier_id=$2,total_amount=$3,version=version+1 WHERE id=$1',[id,input.supplierId,money(total)]);
      return {id,status:'DRAFT',version:po.version+1,total:money(total)};
    }, async client => {
      await client.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[RBAC_GRAPH_LOCK_KEY]);
      await client.query('SELECT id FROM users WHERE id=$1 FOR SHARE',[actor]);
      await this.sessions.requirePermissionOnClient(client,token,actor,'UC31');
      if (!(await client.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE",[actor])).rowCount) throw new ConflictException('Nhân viên chưa hợp lệ.');
    });
  }

  async cancelApproved(id:string,expectedVersion:number,reason:string,key:string,actor:string){
    reason=reason.trim();if(reason.length<5)throw new BadRequestException('Cần lý do hủy.');
    return this.operation(key,actor,{action:'CANCEL_APPROVED',id,expectedVersion,reason},async client=>{
      const po=(await client.query<{status:string;version:number;period:string|null}>(`SELECT status,version,
        to_char(approved_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS period FROM purchase_orders WHERE id=$1 FOR UPDATE`,[id])).rows[0];
      if(!po)throw new NotFoundException();
      // SENT requires a supplier cancellation workflow. Partial receipts are never reversed here.
      if(po.status!=='APPROVED'||po.version!==expectedVersion||!po.period||po.version>=2147483647)throw new ConflictException('Không thể hủy đơn ở trạng thái này.');
      const budget=await this.budgets.summary(client,po.period,'0.00',true);
      if(budget.state!=='CONFIGURED')throw new ConflictException('Cần ngân sách hợp lệ để giải phóng cam kết.');
      const blocked=await client.query(`SELECT 1 WHERE
        EXISTS(SELECT 1 FROM purchase_order_items WHERE purchase_order_id=$1 AND quantity_received>0)
        OR EXISTS(SELECT 1 FROM goods_receipts WHERE purchase_order_id=$1)
        OR EXISTS(SELECT 1 FROM debts WHERE source_type='PURCHASE_ORDER' AND source_id=$1)
        OR EXISTS(SELECT 1 FROM cash_transactions WHERE source_type='PURCHASE_ORDER' AND source_id=$1)
        OR EXISTS(SELECT 1 FROM stock_movements WHERE source_type='PURCHASE_ORDER' AND source_id=$1)
        OR EXISTS(SELECT 1 FROM shipments WHERE purchase_order_id=$1 AND status<>'CANCELED')`,[id]);
      if(blocked.rowCount)throw new ConflictException('Đơn còn nhận hàng, thanh toán hoặc nghĩa vụ liên quan.');
      await client.query("UPDATE purchase_orders SET status='CANCELED',version=version+1 WHERE id=$1",[id]);
      return {id,status:'CANCELED',version:po.version+1,budget:await this.budgets.summary(client,po.period)};
    });
  }

  async recordSupplierSend(id:string,input:RecordSupplierSendDto,key:string,actor:string){
    const reference=input.reference.trim();
    let url:URL;try{url=new URL(input.evidenceUrl);}catch{throw new BadRequestException('URL bằng chứng không hợp lệ.');}
    const sentAt=new Date(input.sentAt);
    if(reference.length<5||/[\u0000-\u001f\u007f]/.test(reference)||url.protocol!=='https:'||url.username||url.password||!Number.isFinite(sentAt.getTime()))throw new BadRequestException('Bằng chứng gửi không hợp lệ.');
    const payload={action:'RECORD_SUPPLIER_SEND',id,expectedVersion:input.expectedVersion,channel:input.channel,reference,evidenceUrl:url.href,sentAt:sentAt.toISOString()};
    return this.operation(key,actor,payload,async client=>{
      const po=await this.approvalState.load(client,id,true);
      if(po.status!=='APPROVED'||po.version!==input.expectedVersion||po.version>=2147483647||!po.approvedAt)throw new ConflictException('Đơn chưa đủ điều kiện gửi.');
      if(po.supplierStatus!=='ACTIVE'||!po.lines.length||po.lines.some(line=>line.status!=='ACTIVE'||line.received!==0))throw new ConflictException('Nhà cung cấp hoặc dòng hàng không hợp lệ.');
      const approval=(await client.query<{id:string;requested_by:string;approver_id:string|null;requested_version:number;requested_amount:string;decided_at:Date|null;
        request_payload:{supplier?:{id:string;name:string};lines?:Array<{productId:string;sku:string;name:string;quantity:number;unitCost:string}>}}>(`
        SELECT id,requested_by,approver_id,requested_version,requested_amount,decided_at,request_payload FROM approval_requests
        WHERE approval_type='PURCHASE_ORDER' AND ref_type='purchase_orders' AND ref_id=$1 AND status='APPROVED'
        ORDER BY id DESC LIMIT 1 FOR SHARE`,[id])).rows[0];
      if(!approval||!approval.approver_id||approval.approver_id===po.createdBy||approval.approver_id===approval.requested_by||
        approval.requested_version+1!==po.version||!approval.decided_at||approval.decided_at.getTime()!==po.approvedAt.getTime())throw new ConflictException('Quyết định duyệt không khớp đơn hiện tại.');
      const snapshot=approval.request_payload;
      if(!snapshot?.supplier||snapshot.supplier.id!==po.supplierId||!Array.isArray(snapshot.lines)||snapshot.lines.length!==po.lines.length)throw new ConflictException('Thiếu ảnh chụp phê duyệt hợp lệ.');
      const canonical=(lines:Array<{productId:string;quantity:number;unitCost:string}>)=>JSON.stringify(lines.map(line=>({id:line.productId,quantity:line.quantity,cost:cents(line.unitCost).toString()})).sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1));
      const total=po.lines.reduce((sum,line)=>sum+cents(line.unitCost)*BigInt(line.quantity),0n);
      if(new Set(po.lines.map(line=>line.productId)).size!==po.lines.length||total!==cents(po.total)||total!==cents(approval.requested_amount)||canonical(snapshot.lines)!==canonical(po.lines))throw new ConflictException('Dữ liệu đã thay đổi sau duyệt.');
      const proof=(await client.query<{data:{result:{version:number;status:string;budget?:{period:string}}}}>(`SELECT after_json AS data FROM audit_logs WHERE action='PURCHASE_APPROVAL_DECIDED'
        AND entity='approval_requests' AND entity_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 1`,[approval.id,approval.approver_id])).rows[0]?.data;
      const period=(await client.query<{period:string}>("SELECT to_char($1::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS period",[po.approvedAt])).rows[0].period;
      if(proof?.result?.status!=='APPROVED'||proof.result.version!==po.version||proof.result.budget?.period!==period)throw new ConflictException('Thiếu bằng chứng duyệt và cam kết ngân sách.');
      const budget=await this.budgets.summary(client,period,'0.00',true);
      if(budget.state!=='CONFIGURED')throw new ConflictException('Cần kiểm tra ngân sách đã cam kết.');
      const now=(await client.query<{now:Date}>('SELECT clock_timestamp() AS now')).rows[0].now;
      if(sentAt.getTime()<po.approvedAt.getTime()||sentAt.getTime()>now.getTime())throw new BadRequestException('Thời điểm gửi phải sau duyệt và không ở tương lai.');
      const existing=await client.query(`SELECT id FROM audit_logs WHERE action='PROCUREMENT_OPERATION'
        AND after_json->'payload'->>'action'='RECORD_SUPPLIER_SEND' AND after_json->'result'->>'id'=$1 LIMIT 1`,[id]);
      const receipts=await client.query('SELECT id FROM goods_receipts WHERE purchase_order_id=$1 LIMIT 1',[id]);
      if(existing.rowCount||receipts.rowCount)throw new ConflictException('Đơn đã có ghi nhận gửi hoặc nhận hàng cần đối soát.');
      await this.approvalState.markSent(client,id,po.version);
      const username=(await client.query<{username:string}>('SELECT username FROM users WHERE id=$1',[actor])).rows[0].username;
      const transmission={mode:'MANUAL_EVIDENCE',channel:input.channel,reference,evidenceUrl:url.href,sentAt:sentAt.toISOString(),recordedAt:now.toISOString(),recordedBy:username,
        approvalId:approval.id,purchaseOrderCode:po.code,total:po.total,supplier:snapshot.supplier,lines:snapshot.lines,budgetPeriod:period};
      return{id,status:'SENT',version:po.version+1,transmission,budget:await this.budgets.summary(client,period)};
    });
  }
}
