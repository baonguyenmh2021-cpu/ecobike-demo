import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { TransactionService } from '../../database/transaction.service';
import { PurchaseOrderApprovalStateService } from '../procurement/purchase-order-approval-state.service';
import { PurchaseDecisionDto } from './purchase-approval.dto';
import { PurchaseBudgetService } from '../settings/purchase-budget.service';
export type PurchaseApprovalScope='UC50'|'UC58';

interface RequestRow {
  id: string; ref_id: string; requested_by: string; requested_amount: string; status: string;
  requested_version: number; expires_at: Date | null; expired: boolean; reason: string | null;
  approver: string | null; decided_at: Date | null;
  request_payload: {version?: number; supplier?: {id: string}; lines?: Array<{productId: string; quantity: number; unitCost: string}>} | null;
}
function cents(value: string) {const [whole,fraction='']=value.split('.');return BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));}

@Injectable()
export class PurchaseApprovalService {
  constructor(private readonly db: DatabaseService, private readonly tx: TransactionService,
    private readonly orders: PurchaseOrderApprovalStateService,private readonly budgets:PurchaseBudgetService) {}

  private async limit(client?: PoolClient,lock=false) {
    const sql="SELECT setting_value FROM system_settings WHERE setting_key='MANAGER_PO_LIMIT'"+(lock?' FOR SHARE':'');
    const row=(client?await client.query<{setting_value:string}>(sql):await this.db.query<{setting_value:string}>(sql)).rows[0];
    const value=row?.setting_value;
    if(!value||!/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(value)||cents(value)<=0n)throw new ServiceUnavailableException('Chưa có hạn mức hợp lệ.');
    return value;
  }

  async list(page:number,status:string,scope:PurchaseApprovalScope) {
    const limit=await this.limit();
    const result=await this.db.query(`WITH filtered AS (
      SELECT a.id,a.status,a.requested_version,a.created_at,a.requested_amount,po.code,po.id AS order_id,
        s.name AS supplier,u.username AS requester FROM approval_requests a JOIN purchase_orders po ON po.id=a.ref_id
        JOIN suppliers s ON s.id=po.supplier_id JOIN users u ON u.id=a.requested_by
        WHERE a.approval_type='PURCHASE_ORDER' AND a.ref_type='purchase_orders'
          AND (($4::text='UC50' AND po.total_amount<=$1::numeric) OR ($4::text='UC58' AND po.total_amount>$1::numeric))
          AND ($2::text='' OR a.status=$2)
      ) SELECT count(*)::int AS total,COALESCE((SELECT json_agg(row ORDER BY row.id::bigint DESC) FROM (
        SELECT id::text AS id,status,requested_version AS "requestedVersion",created_at AS "createdAt",
          requested_amount::text AS amount,code,order_id::text AS "purchaseOrderId",supplier,requester
        FROM filtered ORDER BY filtered.id DESC LIMIT 20 OFFSET $3
      ) row),'[]'::json) AS requests FROM filtered`,[limit,status,(page-1)*20,scope]);
    return {...result.rows[0],page,pageSize:20,managerLimit:limit};
  }

  private async request(client:PoolClient,id:string,lock:boolean) {
    const row=(await client.query<RequestRow>(`SELECT a.id,a.ref_id,a.requested_by,a.requested_amount,a.status,a.requested_version,
      a.expires_at,(a.expires_at IS NOT NULL AND a.expires_at<=now()) AS expired,a.request_payload,a.reason,
      a.decided_at,(SELECT username FROM users WHERE id=a.approver_id) AS approver
      FROM approval_requests a WHERE a.id=$1 AND a.approval_type='PURCHASE_ORDER' AND a.ref_type='purchase_orders'
      ${lock?'FOR UPDATE OF a':''}`,[id])).rows[0];
    if(!row)throw new NotFoundException('Không tìm thấy yêu cầu duyệt.');return row;
  }

  async detail(id:string,actor:string,scope:PurchaseApprovalScope) {
    return this.tx.run(async client=>{
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const limit=await this.limit(client);
      const request=await this.request(client,id,false),order=await this.orders.load(client,request.ref_id,false);
      if((scope==='UC50')!==(cents(order.total)<=cents(limit)))throw new ForbiddenException('Sai tuyến phê duyệt.');
      const budget=await this.budgets.summary(client,await this.budgets.currentPeriod(client),request.status==='SUBMITTED'&&order.status==='SUBMITTED'?order.total:'0.00');
      return {id:request.id,status:request.status,requestedVersion:request.requested_version,amount:request.requested_amount,
        expired:request.expired,expiresAt:request.expires_at,reason:request.reason,approver:request.approver,decidedAt:request.decided_at,
        selfRequested:request.requested_by===actor||order.createdBy===actor,managerLimit:limit,budget,
        order:{id:order.id,code:order.code,status:order.status,version:order.version,total:order.total,supplier:order.supplier,
          supplierStatus:order.supplierStatus,lines:order.lines}};
    });
  }

  async decide(id:string,input:PurchaseDecisionDto,key:string,actor:string,scope:PurchaseApprovalScope) {
    const reason=input.reason.trim();if(reason.length<5)throw new BadRequestException('Cần lý do rõ ràng.');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần khóa UUID.');
    const operationKey=`${scope}:${key.toLowerCase()}`,payload={actor,id,scope,expectedVersion:input.expectedVersion,decision:input.decision,reason};
    const fingerprint=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return this.tx.run(async client=>{
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);
      const prior=(await client.query<{data:{fingerprint:string;result:unknown}}>(`SELECT after_json AS data FROM audit_logs
        WHERE action='PURCHASE_APPROVAL_DECIDED' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1`,[operationKey])).rows[0];
      if(prior){if(prior.data.fingerprint!==fingerprint)throw new ConflictException('Khóa đã dùng với nội dung khác.');return prior.data.result;}
      const identity=await this.request(client,id,false);
      // Match UC31 lock order: PO first, then approval. Never lock the approval before its PO.
      const order=await this.orders.load(client,identity.ref_id,true),request=await this.request(client,id,true);
      if(request.ref_id!==order.id)throw new ConflictException('Nguồn yêu cầu thay đổi.');
      if(!(await client.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE",[actor])).rowCount)throw new ForbiddenException('Nhân viên chưa hợp lệ.');
      if(request.requested_by===actor||order.createdBy===actor)throw new ForbiddenException('Không được tự duyệt.');
      const limit=await this.limit(client,true);
      if((scope==='UC50')!==(cents(order.total)<=cents(limit)))throw new ForbiddenException('Sai tuyến phê duyệt.');
      if(request.status!=='SUBMITTED'||order.status!=='SUBMITTED'||request.expired||
        request.requested_version!==input.expectedVersion||order.version!==input.expectedVersion)throw new ConflictException('Yêu cầu đã hết hiệu lực hoặc thay đổi.');
      const competing=await client.query(`SELECT id FROM approval_requests WHERE approval_type='PURCHASE_ORDER'
        AND ref_type='purchase_orders' AND ref_id=$1 AND status IN ('SUBMITTED','PENDING') AND id<>$2`,[order.id,id]);
      if(competing.rowCount)throw new ConflictException('Có yêu cầu duyệt trùng.');
      const total=order.lines.reduce((sum,line)=>sum+cents(line.unitCost)*BigInt(line.quantity),0n);
      if(!order.lines.length||new Set(order.lines.map(line=>line.productId)).size!==order.lines.length||
        total!==cents(order.total)||request.requested_amount===null||total!==cents(request.requested_amount)||
        order.lines.some(line=>line.received!==0))throw new ConflictException('Dữ liệu đơn không nhất quán.');
      const snapshot=request.request_payload;
      if(snapshot?.version!==undefined&&snapshot.version!==order.version)throw new ConflictException('Ảnh chụp phiên bản không khớp.');
      if(snapshot?.supplier&&snapshot.supplier.id!==order.supplierId)throw new ConflictException('Nhà cung cấp đã thay đổi.');
      if(snapshot?.lines){
        const canonical=(lines:Array<{productId:string;quantity:number;unitCost:string}>)=>JSON.stringify(lines.map(line=>({id:line.productId,quantity:line.quantity,cost:cents(line.unitCost).toString()})).sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1));
        if(canonical(snapshot.lines)!==canonical(order.lines))throw new ConflictException('Dòng hàng đã thay đổi.');
      }
      if(input.decision==='APPROVED'&&(order.supplierStatus!=='ACTIVE'||order.lines.some(line=>line.status!=='ACTIVE')))throw new ConflictException('Nhà cung cấp hoặc sản phẩm không hoạt động.');
      const budget=input.decision==='APPROVED'?await this.budgets.checkApproval(client,order.total):null;
      await client.query(`UPDATE approval_requests SET status=$2,approver_id=$3,reason=$4,decided_at=now() WHERE id=$1`,[id,input.decision,actor,reason]);
      await this.orders.applyDecision(client,order.id,order.version,input.decision);
      const result={approvalId:id,purchaseOrderId:order.id,status:input.decision,version:order.version+1,budget:budget?await this.budgets.summary(client,budget.period):null};
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json)
        VALUES ($1,'PURCHASE_APPROVAL_DECIDED','approval_requests',$2,$3::jsonb)`,[actor,id,JSON.stringify({operationKey,fingerprint,result,payload,budgetBefore:budget})]);
      return result;
    });
  }
}
