import {createHash} from 'node:crypto';
import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import type {PoolClient} from 'pg';
import {DatabaseService} from '../../database/database.service';
import {TransactionService} from '../../database/transaction.service';
import {WarrantyActivationService} from '../warranties/warranty-activation.service';
import {CreateShipmentDto,ShipmentEventDto} from './shipping.dto';
interface Shipment {id:string;shipment_type:string;order_id:string|null;purchase_order_id:string|null;status:string;}
@Injectable()
export class ShippingService {
  constructor(private readonly db:DatabaseService,private readonly tx:TransactionService,private readonly warrantyActivation:WarrantyActivationService){}
  async list(page:number,status:string|null){
    const result=await this.db.query<{total:number;shipments:unknown[];carriers:unknown[]}>(`WITH filtered AS (
      SELECT s.*,COALESCE(o.code,p.code) AS source_code,c.name AS carrier_name FROM shipments s
      LEFT JOIN orders o ON o.id=s.order_id LEFT JOIN purchase_orders p ON p.id=s.purchase_order_id
      LEFT JOIN carriers c ON c.id=s.carrier_id WHERE ($1::text IS NULL OR s.status=$1)
    ) SELECT (SELECT count(*)::int FROM filtered) AS total,
      COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (
        SELECT id::text AS id,shipment_type AS "shipmentType",COALESCE(order_id,purchase_order_id)::text AS "sourceId",
          source_code AS "sourceCode",carrier_name AS "carrierName",tracking_code AS "trackingCode",status,
          delivered_at AS "deliveredAt",cod_collected::text AS "codCollected",proof_url AS "proofUrl",failure_reason AS "failureReason"
        FROM filtered ORDER BY filtered.id DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS shipments,
      COALESCE((SELECT json_agg(c ORDER BY c.name,c.id) FROM (SELECT id::text AS id,name FROM carriers WHERE status='ACTIVE') c),'[]'::json) AS carriers`,[status,(page-1)*20]);
    return {...result.rows[0],page,pageSize:20};
  }
  private async operation<T>(key:string,payload:unknown,actor:string,work:(c:PoolClient)=>Promise<T>):Promise<T>{
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    const operationKey=`UC32:${key.toLowerCase()}`,fingerprint=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return this.tx.run(async c=>{
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);
      const prior=await c.query<{data:{fingerprint:string;result:T}}>(`SELECT after_json AS data FROM audit_logs WHERE action='SHIPMENT_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1`,[operationKey]);
      if(prior.rows[0]){if(prior.rows[0].data.fingerprint!==fingerprint)throw new ConflictException('Khóa vận chuyển đã dùng với dữ liệu khác.');return prior.rows[0].data.result;}
      if(!(await c.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE",[actor])).rowCount)throw new ConflictException('Nhân viên kho chưa hợp lệ.');
      const result=await work(c);
      await c.query(`INSERT INTO audit_logs(user_id,action,entity,after_json) VALUES ($1,'SHIPMENT_OPERATION','shipments',$2::jsonb)`,[actor,JSON.stringify({operationKey,fingerprint,result,payload})]);
      return result;
    });
  }
  private async lockSource(c:PoolClient,type:string,id:string){
    return type==='OUTBOUND'?(await c.query<{status:string;fulfillment_method:string}>(`SELECT status,fulfillment_method FROM orders WHERE id=$1 FOR UPDATE`,[id])).rows[0]
      :(await c.query<{status:string;approved_at:Date|null}>(`SELECT status,approved_at FROM purchase_orders WHERE id=$1 FOR UPDATE`,[id])).rows[0];
  }
  async create(input:CreateShipmentDto,key:string,actor:string){
    for(const value of [input.sourceId,input.carrierId])if(BigInt(value)>9223372036854775807n)throw new BadRequestException('ID nguồn hoặc hãng không hợp lệ.');
    return this.operation(key,{action:'CREATE',...input},actor,async c=>{
      const source=await this.lockSource(c,input.shipmentType,input.sourceId);
      if(!source)throw new NotFoundException('Không tìm thấy chứng từ nguồn.');
      if(input.shipmentType==='OUTBOUND'){
        if(source.status!=='PICKED'|| !('fulfillment_method' in source)||source.fulfillment_method!=='DELIVERY')throw new ConflictException('Đơn giao hàng chưa xuất kho đầy đủ.');
        const items=await c.query(`SELECT oi.id FROM order_items oi WHERE oi.order_id=$1 AND
          (COALESCE((SELECT sum(quantity) FROM inventory_reservations WHERE order_item_id=oi.id AND status='ISSUED'),0)<>oi.quantity
          OR COALESCE((SELECT -sum(signed_qty) FROM stock_movements WHERE source_type='ORDER' AND source_id=$1 AND source_line_id=oi.id AND movement_type='SALE_ISSUE'),0)<>oi.quantity)`,[input.sourceId]);
        if(items.rowCount || !(await c.query('SELECT id FROM order_items WHERE order_id=$1 LIMIT 1',[input.sourceId])).rowCount)throw new ConflictException('Xuất kho và các dòng hàng chưa khớp.');
      }else if(!('approved_at' in source)||!source.approved_at||!['APPROVED','SENT','PARTIALLY_RECEIVED'].includes(source.status))throw new ConflictException('Đơn nhập chưa duyệt hoặc đã kết thúc.');
      const existing=await c.query(`SELECT id FROM shipments WHERE shipment_type=$1::text AND
        (($1::text='OUTBOUND' AND order_id=$2) OR ($1::text='INBOUND' AND purchase_order_id=$2 AND status NOT IN ('DELIVERED','CANCELED')))`,[input.shipmentType,input.sourceId]);
      if(existing.rowCount)throw new ConflictException('Nguồn đã có vận đơn đang xử lý hoặc đã giao.');
      if(!(await c.query("SELECT id FROM carriers WHERE id=$1 AND status='ACTIVE' FOR SHARE",[input.carrierId])).rowCount)throw new ConflictException('Hãng vận chuyển không hoạt động.');
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`tracking:${input.carrierId}:${input.trackingCode}`]);
      if((await c.query('SELECT id FROM shipments WHERE carrier_id=$1 AND tracking_code=$2',[input.carrierId,input.trackingCode])).rowCount)throw new ConflictException('Mã vận đơn đã được sử dụng.');
      const row=(await c.query<{id:string}>(`INSERT INTO shipments(shipment_type,order_id,purchase_order_id,carrier_id,tracking_code,status)
        VALUES ($1::text,CASE WHEN $1::text='OUTBOUND' THEN $2::bigint END,CASE WHEN $1::text='INBOUND' THEN $2::bigint END,$3,$4,'PENDING') RETURNING id`,[input.shipmentType,input.sourceId,input.carrierId,input.trackingCode])).rows[0];
      return {shipmentId:row.id,status:'PENDING'};
    });
  }
  async event(id:string,input:ShipmentEventDto,key:string,actor:string){
    if(input.status==='FAILED'&&!input.failureReason?.trim())throw new BadRequestException('Cần lý do giao thất bại.');
    return this.operation(key,{action:'EVENT',id,...input},actor,async c=>{
      const initial=(await c.query<Shipment>('SELECT id,shipment_type,order_id,purchase_order_id,status FROM shipments WHERE id=$1',[id])).rows[0];
      if(!initial)throw new NotFoundException('Không tìm thấy vận đơn.');
      const sourceId=initial.order_id??initial.purchase_order_id;
      const source=await this.lockSource(c,initial.shipment_type,sourceId!);
      const row=(await c.query<Shipment>('SELECT id,shipment_type,order_id,purchase_order_id,status FROM shipments WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!source || row.status!==input.expectedStatus)throw new ConflictException('Vận đơn đã thay đổi, cần tải lại.');
      const allowed:Record<string,string[]>=row.shipment_type==='INBOUND'
        ? {PENDING:['HANDED_OVER'],HANDED_OVER:['PARTIALLY_DELIVERED','DELIVERED','FAILED'],PARTIALLY_DELIVERED:['PARTIALLY_DELIVERED','DELIVERED','FAILED'],FAILED:['HANDED_OVER']}
        : {PENDING:['HANDED_OVER'],HANDED_OVER:['DELIVERED','FAILED'],FAILED:['HANDED_OVER']};
      if(!allowed[row.status]?.includes(input.status))throw new ConflictException('Chuyển trạng thái không hợp lệ.');
      if(row.shipment_type==='OUTBOUND'){
        if(source.status!==(row.status==='PENDING'?'PICKED':'HANDED_OVER'))throw new ConflictException('Trạng thái đơn không khớp vận đơn.');
        if(input.status==='HANDED_OVER')await c.query("UPDATE orders SET status='HANDED_OVER',version=version+1 WHERE id=$1",[sourceId]);
        if(input.status==='DELIVERED'){
          const delivered=(await c.query<{delivered_at:Date}>("UPDATE orders SET status='DELIVERED',delivered_at=now(),version=version+1 WHERE id=$1 RETURNING delivered_at",[sourceId])).rows[0];
          await this.warrantyActivation.activateOrderWarrantiesOnClient(c,sourceId!,delivered.delivered_at,actor);
        }
      }else if(!('approved_at' in source)||!source.approved_at||!['APPROVED','SENT','PARTIALLY_RECEIVED'].includes(source.status))throw new ConflictException('Đơn nhập không còn đủ điều kiện vận chuyển.');
      await c.query(`UPDATE shipments SET status=$2::text,proof_url=$3,failure_reason=$4,
        delivered_at=CASE WHEN $2::text='DELIVERED' THEN now() ELSE delivered_at END WHERE id=$1`,[id,input.status,input.proofUrl,input.status==='FAILED'?input.failureReason:null]);
      return {shipmentId:id,status:input.status};
    });
  }
}
