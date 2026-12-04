import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { TransactionService } from '../../database/transaction.service';
import { InventoryReceiptService } from '../inventory/inventory-receipt.service';
import { CreateReceiptDto,ResolveReceiptQcDto } from './goods-receipts.dto';
import { purchaseId } from '../procurement/procurement.service';
import { PurchaseOrderReceiptStateService } from '../procurement/purchase-order-receipt-state.service';
import { toCents } from '../settings/purchase-budget.service';

@Injectable()
export class GoodsReceiptsService {
  constructor(private readonly tx:TransactionService,private readonly inventory:InventoryReceiptService,private readonly procurement:PurchaseOrderReceiptStateService){}
  async inspect(id:string,page:number){
    return this.tx.run(async client=>{
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const source=(await client.query(`SELECT po.id::text AS id,po.code,po.status,po.version,po.approved_at AS "approvedAt",
        po.total_amount::text AS total,s.name AS supplier FROM purchase_orders po JOIN suppliers s ON s.id=po.supplier_id WHERE po.id=$1`,[id])).rows[0];
      if(!source)throw new NotFoundException('Không tìm thấy đơn nhập.');
      const lines=(await client.query(`SELECT l.id::text AS id,p.sku,p.name,p.product_kind AS kind,l.product_id::text AS "productId",
        l.quantity_ordered AS ordered,l.quantity_received AS received,(l.quantity_ordered::bigint-l.quantity_received)::text AS remaining,
        l.unit_cost::text AS "unitCost",i.quantity_on_hand AS "onHand",i.quarantine_quantity AS quarantine,i.reserved_quantity AS reserved,
        (i.quantity_on_hand::bigint-i.quarantine_quantity-i.reserved_quantity)::text AS available,i.average_unit_cost::text AS "averageCost"
        FROM purchase_order_items l JOIN products p ON p.id=l.product_id LEFT JOIN inventories i ON i.product_id=p.id
        WHERE l.purchase_order_id=$1 ORDER BY l.product_id,l.id`,[id])).rows;
      const history=(await client.query(`SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (
        SELECT g.id::text AS id,g.code,g.received_at AS "receivedAt",g.qc_status AS "qcStatus",
          COALESCE(sum(l.received_qty),0)::text AS received,COALESCE(sum(l.accepted_qty),0)::text AS accepted,
          COALESCE(sum(l.rejected_qty),0)::text AS rejected,COALESCE(sum(l.pending_qc_qty),0)::text AS pending
        FROM goods_receipts g LEFT JOIN goods_receipt_items l ON l.goods_receipt_id=g.id WHERE g.purchase_order_id=$1
        GROUP BY g.id ORDER BY g.id DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS receipts
        FROM goods_receipts WHERE purchase_order_id=$1`,[id,(page-1)*20])).rows[0];
      return {source,lines,...history,page,pageSize:20};
    });
  }
  async detail(id:string,page:number){return this.tx.run(async client=>{
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const receipt=(await client.query(`SELECT g.id::text AS id,g.code,g.purchase_order_id::text AS "purchaseOrderId",g.received_at AS "receivedAt",g.qc_status AS "qcStatus"
      FROM goods_receipts g WHERE g.id=$1`,[id])).rows[0];
    if(!receipt)throw new NotFoundException('Không tìm thấy phiếu nhận.');
    const lines=(await client.query(`SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint) FROM (
      SELECT l.id::text AS id,p.sku,p.name,p.product_kind AS kind,l.purchase_order_item_id::text AS "purchaseOrderItemId",
        l.received_qty AS received,l.accepted_qty AS accepted,l.rejected_qty AS rejected,l.pending_qc_qty AS pending,
        l.actual_unit_cost::text AS "unitCost",l.qc_note AS note,(SELECT count(*)::int FROM vehicle_units v WHERE v.goods_receipt_item_id=l.id) AS "vehicleCount"
      FROM goods_receipt_items l JOIN products p ON p.id=l.product_id WHERE l.goods_receipt_id=$1 ORDER BY l.id LIMIT 20 OFFSET $2
      ) r),'[]'::json) AS items FROM goods_receipt_items WHERE goods_receipt_id=$1`,[id,(page-1)*20])).rows[0];
    return {receipt,...lines,page,pageSize:20};
  });}
  async create(input:CreateReceiptDto,key:string,actor:string){
    purchaseId(input.purchaseOrderId);
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    const lines=[...input.lines].sort((a,b)=>BigInt(a.purchaseOrderItemId)<BigInt(b.purchaseOrderItemId)?-1:1);
    if(new Set(lines.map(l=>l.purchaseOrderItemId)).size!==lines.length)throw new BadRequestException('Dòng đơn nhập bị lặp.');
    for(const l of lines){purchaseId(l.purchaseOrderItemId);if(l.accepted+l.rejected+l.pending!==l.received||l.note.trim().length<5||/[\x00-\x1f\x7f]/.test(l.note))throw new BadRequestException('Tổng QC hoặc ghi chú không hợp lệ.');
      for(const v of l.vehicles)if(!v.frameNumber.trim()||[v.frameNumber,v.motorNumber,v.batterySerial].some(s=>s!==undefined&&(!s.trim()||/[\x00-\x1f\x7f]/.test(s))))throw new BadRequestException('Thông tin số khung/serial không hợp lệ.');}
    const payload={...input,lines},operationKey=`UC27:${key.toLowerCase()}`,fingerprint=createHash('sha256').update(JSON.stringify({actor,payload})).digest('hex');
    try{return await this.tx.run(async client=>{
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);
      if(!(await client.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE",[actor])).rowCount)throw new ConflictException('Nhân viên chưa hợp lệ.');
      const prior=(await client.query("SELECT after_json FROM audit_logs WHERE action='GOODS_RECEIPT_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1",[operationKey])).rows[0];
      if(prior){if(prior.after_json.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');return prior.after_json.result;}
      const po=(await client.query('SELECT * FROM purchase_orders WHERE id=$1 FOR UPDATE',[input.purchaseOrderId])).rows[0];
      if(!po)throw new NotFoundException('Không tìm thấy đơn nhập.');
      if(!po.approved_at||!['SENT','PARTIALLY_RECEIVED'].includes(po.status)||po.version!==input.expectedVersion)throw new ConflictException('Đơn cần được gửi và đúng phiên bản trước khi nhận.');
      const source=(await client.query(`SELECT l.*,p.product_kind,p.status AS product_status FROM purchase_order_items l JOIN products p ON p.id=l.product_id
        WHERE l.purchase_order_id=$1 ORDER BY l.product_id,l.id FOR UPDATE OF l,p`,[po.id])).rows;
      if(!source.length||new Set(source.map(l=>l.product_id)).size!==source.length)throw new ConflictException('Dòng đơn nhập cần đối soát.');
      const total=(await client.query('SELECT sum(quantity_ordered*unit_cost)= $2::numeric AS valid FROM purchase_order_items WHERE purchase_order_id=$1',[po.id,po.total_amount])).rows[0];
      if(!total.valid)throw new ConflictException('Tổng đơn nhập không khớp dòng.');
      const sent=(await client.query(`SELECT after_json->'result'->'transmission' AS proof FROM audit_logs
        WHERE action='PROCUREMENT_OPERATION' AND after_json->'payload'->>'action'='RECORD_SUPPLIER_SEND'
        AND after_json->'result'->>'id'=$1 ORDER BY id DESC LIMIT 1`,[po.id])).rows[0]?.proof;
      // Preserve baseline legacy receipts; when immutable send evidence exists, its approved source must still match.
      if(sent){
        if(sent.supplier?.id!==po.supplier_id||!Array.isArray(sent.lines)||sent.lines.length!==source.length||
          new Set(sent.lines.map((l:{productId:string})=>l.productId)).size!==source.length||
          source.some(row=>!sent.lines.some((l:{productId:string;quantity:number;unitCost:string})=>l.productId===row.product_id&&l.quantity===row.quantity_ordered&&
            typeof l.unitCost==='string'&&/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(l.unitCost)&&toCents(l.unitCost)===toCents(row.unit_cost))))throw new ConflictException('Dòng nhập đã thay đổi so với chứng từ gửi được duyệt.');
      }
      for(const line of lines){const row=source.find(l=>l.id===line.purchaseOrderItemId);
        if(!row||row.product_status!=='ACTIVE'||line.received>row.quantity_ordered-row.quantity_received)throw new ConflictException('Sản phẩm hoặc lượng nhận vượt số còn lại.');
        if(row.product_kind==='VEHICLE'){
          if(line.vehicles.length!==line.received||['ACCEPTED','REJECTED','PENDING'].some((q,index)=>line.vehicles.filter(v=>v.quality===q).length!==[line.accepted,line.rejected,line.pending][index]))throw new BadRequestException('Mỗi xe thực nhận cần số khung và kết quả QC tương ứng.');
        }else if(line.vehicles.length)throw new BadRequestException('Phụ kiện không dùng số khung.');
      }
      const receipt=await this.allocate(client,po.id,lines.some(l=>l.pending>0)?'PARTIAL':'COMPLETED');
      // Stock locks use the same product order across receipts, including receipts from different POs.
      const ordered=[...lines].sort((a,b)=>{const pa=source.find(l=>l.id===a.purchaseOrderItemId)!.product_id,pb=source.find(l=>l.id===b.purchaseOrderItemId)!.product_id;return BigInt(pa)<BigInt(pb)?-1:1;});
      for(const line of ordered){const row=source.find(l=>l.id===line.purchaseOrderItemId)!;
        const item=(await client.query(`INSERT INTO goods_receipt_items(goods_receipt_id,product_id,received_qty,accepted_qty,rejected_qty,pending_qc_qty,actual_unit_cost,purchase_order_item_id,qc_note)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,[receipt.id,row.product_id,line.received,line.accepted,line.rejected,line.pending,row.unit_cost,row.id,line.note.trim()])).rows[0];
        await this.inventory.receive(client,line,row.product_id,row.product_kind,row.unit_cost,receipt.id,item.id,actor);
        await this.procurement.addReceived(client,row.id,line.received);
      }
      const status=await this.procurement.completeBatch(client,po.id,po.version);
      const result={id:receipt.id,code:receipt.code,purchaseOrderId:po.id,status,version:po.version+1,qcStatus:receipt.qc_status};
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES ($1,'GOODS_RECEIPT_OPERATION','goods_receipts',$2,$3::jsonb)`,[actor,receipt.id,JSON.stringify({operationKey,fingerprint,payload,result})]);
      return result;
    });}catch(error){if((error as {code?:string}).code==='23505')throw new ConflictException('Số khung, số máy hoặc mã chứng từ đã tồn tại.');throw error;}
  }
  private async allocate(client:PoolClient,po:string,status:string){
    for(let attempt=0;attempt<100;attempt++){
      const id=(await client.query("SELECT nextval(pg_get_serial_sequence('goods_receipts','id'))::text AS id")).rows[0].id;
      const row=(await client.query(`INSERT INTO goods_receipts(id,code,purchase_order_id,received_at,qc_status) VALUES ($1,$2,$3,clock_timestamp(),$4)
        ON CONFLICT DO NOTHING RETURNING id,code,qc_status`,[id,`GR${id}`,po,status])).rows[0];if(row)return row;
    }throw new ConflictException('Không thể cấp mã phiếu nhận.');
  }
  async units(id:string,itemId:string,page:number){return this.tx.run(async client=>{
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    if(!(await client.query('SELECT 1 FROM goods_receipt_items WHERE id=$1 AND goods_receipt_id=$2',[itemId,id])).rowCount)throw new NotFoundException('Không tìm thấy dòng phiếu nhận.');
    const row=(await client.query(`SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint) FROM (
      SELECT v.id::text AS id,frame_number AS "frameNumber",motor_number AS "motorNumber",battery_serial AS "batterySerial",status,
      CASE WHEN m.movement_type='COUNT_RECOVERY' AND m.source_type='STOCK_COUNT' THEN 'STOCK_COUNT' ELSE 'GOODS_RECEIPT' END AS "qcSource",
      CASE WHEN m.movement_type='COUNT_RECOVERY' AND m.source_type='STOCK_COUNT' THEN m.source_id::text END AS "recoveryCountId"
      FROM vehicle_units v LEFT JOIN LATERAL (SELECT movement_type,source_type,source_id FROM stock_movements WHERE vehicle_unit_id=v.id ORDER BY id DESC LIMIT 1) m ON true
      WHERE goods_receipt_item_id=$1 ORDER BY v.id LIMIT 20 OFFSET $2) r),'[]'::json) AS units
      FROM vehicle_units WHERE goods_receipt_item_id=$1`,[itemId,(page-1)*20])).rows[0];return {...row,page,pageSize:20};
  });}
  async resolveQc(id:string,input:ResolveReceiptQcDto,key:string,actor:string){
    purchaseId(input.itemId);for(const v of input.vehicles)purchaseId(v.id);
    const quantity=input.accepted+input.rejected;
    if(quantity<1||quantity>input.expectedPending||input.note.trim().length<5||/[\x00-\x1f\x7f]/.test(input.note))throw new BadRequestException('Số lượng QC hoặc ghi chú không hợp lệ.');
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    const payload={action:'RESOLVE_QC',receiptId:id,...input},operationKey=`UC27:${key.toLowerCase()}`,fingerprint=createHash('sha256').update(JSON.stringify({actor,payload})).digest('hex');
    return this.tx.run(async client=>{
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);
      if(!(await client.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE",[actor])).rowCount)throw new ConflictException('Nhân viên chưa hợp lệ.');
      const prior=(await client.query("SELECT after_json FROM audit_logs WHERE action='GOODS_RECEIPT_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1",[operationKey])).rows[0];
      if(prior){if(prior.after_json.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');return prior.after_json.result;}
      const source=(await client.query('SELECT purchase_order_id FROM goods_receipts WHERE id=$1',[id])).rows[0];
      if(!source?.purchase_order_id)throw new ConflictException('Phiếu nhận chưa có nguồn PO hợp lệ.');
      // PO -> receipt -> product -> inventory is shared with receipt creation; no stock locks precede the PO.
      const po=(await client.query('SELECT status,approved_at FROM purchase_orders WHERE id=$1 FOR UPDATE',[source.purchase_order_id])).rows[0];
      if(!po?.approved_at||!['PARTIALLY_RECEIVED','RECEIVED'].includes(po.status))throw new ConflictException('Nguồn PO không cho phép QC.');
      await client.query('SELECT id FROM goods_receipts WHERE id=$1 FOR UPDATE',[id]);
      const item=(await client.query(`SELECT l.*,p.product_kind FROM goods_receipt_items l JOIN products p ON p.id=l.product_id
        WHERE l.id=$1 AND l.goods_receipt_id=$2 FOR UPDATE OF l,p`,[input.itemId,id])).rows[0];
      if(!item||item.pending_qc_qty!==input.expectedPending||item.actual_unit_cost===null)throw new ConflictException('Dòng nhận hoặc lượng chờ QC đã thay đổi.');
      if(!(await client.query('SELECT 1 FROM purchase_order_items WHERE id=$1 AND purchase_order_id=$2 AND product_id=$3',
        [item.purchase_order_item_id,source.purchase_order_id,item.product_id])).rowCount)throw new ConflictException('Dòng phiếu nhận không khớp nguồn PO.');
      await this.inventory.resolveQc(client,input,item.product_id,item.product_kind,item.actual_unit_cost);
      await client.query(`UPDATE goods_receipt_items SET accepted_qty=accepted_qty+$2,rejected_qty=rejected_qty+$3,pending_qc_qty=pending_qc_qty-$2-$3,
        qc_note=$4 WHERE id=$1`,[input.itemId,input.accepted,input.rejected,input.note.trim()]);
      const pending=(await client.query('SELECT 1 FROM goods_receipt_items WHERE goods_receipt_id=$1 AND pending_qc_qty>0 LIMIT 1',[id])).rowCount;
      const qcStatus=pending?'PARTIAL':'COMPLETED';await client.query('UPDATE goods_receipts SET qc_status=$2 WHERE id=$1',[id,qcStatus]);
      const result={id,itemId:input.itemId,qcStatus,pending:input.expectedPending-quantity,accepted:item.accepted_qty+input.accepted,rejected:item.rejected_qty+input.rejected};
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json) VALUES ($1,'GOODS_RECEIPT_OPERATION','goods_receipts',$2,$3::jsonb,$4::jsonb)`,
        [actor,id,JSON.stringify({itemId:item.id,accepted:item.accepted_qty,rejected:item.rejected_qty,pending:item.pending_qc_qty,note:item.qc_note}),JSON.stringify({operationKey,fingerprint,payload,result})]);
      return result;
    });
  }
}
