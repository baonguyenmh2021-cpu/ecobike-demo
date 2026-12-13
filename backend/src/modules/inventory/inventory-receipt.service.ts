import { ConflictException, Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { StockNotificationsService } from '../notifications/stock-notifications.service';
import type { ReceiptLineDto,ResolveReceiptQcDto } from '../goods-receipts/goods-receipts.dto';

@Injectable()
export class InventoryReceiptService {
  constructor(private readonly notifications:StockNotificationsService) {}
  async removeRejected(c:PoolClient,input:{receiptId:string;itemId:string;requestId:string;productId:string;quantity:number;unitIds:string[];kind:'SUPPLIER_RETURN'|'DISPOSAL';cost:string;expectedVersion:number;actor:string}){
    const stock=(await c.query('SELECT * FROM inventories WHERE product_id=$1 FOR UPDATE',[input.productId])).rows[0];
    if(!stock||stock.version!==input.expectedVersion||stock.version>=2147483647||input.quantity<1||stock.quarantine_quantity<input.quantity||stock.quantity_on_hand<stock.reserved_quantity+stock.quarantine_quantity)throw new ConflictException('Tồn cách ly đã đổi hoặc cần đối soát.');
    const units=(await c.query("SELECT v.id::text AS id FROM vehicle_units v WHERE v.id=ANY($1::bigint[]) AND v.product_id=$2 AND v.goods_receipt_item_id=$3 AND v.status='UNSELLABLE' AND v.reserved_order_id IS NULL AND v.actual_cost=$4::numeric ORDER BY v.id FOR UPDATE",[input.unitIds,input.productId,input.itemId,input.cost])).rows;
    if(units.length!==input.unitIds.length)throw new ConflictException('Xe bị loại đã thay đổi.');
    await c.query('UPDATE inventories SET quantity_on_hand=quantity_on_hand-$2,quarantine_quantity=quarantine_quantity-$2,version=version+1 WHERE product_id=$1',[input.productId,input.quantity]);
    const targets:string[]|null[]=input.unitIds.length?input.unitIds:[null];
    for(const unit of targets){
      if(unit)await c.query('UPDATE vehicle_units SET status=$2 WHERE id=$1',[unit,input.kind==='SUPPLIER_RETURN'?'SUPPLIER_RETURNED':'DISPOSED']);
      await c.query(`INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,source_type,source_id,source_line_id,operation_key,actor_id)
        VALUES($1,$2,$3,$4,$5,'RECEIPT_DISPOSITION',$6,$7,$8,$9)`,[input.productId,unit,input.kind==='SUPPLIER_RETURN'?'REJECTED_SUPPLIER_RETURN':'REJECTED_DISPOSAL',unit?-1:-input.quantity,input.cost,input.receiptId,input.itemId,`RD:${input.requestId}:${unit??input.itemId}`,input.actor]);
    }
    await this.notifications.sync(c,input.productId);
  }
  async receive(client:PoolClient, input:ReceiptLineDto, productId:string, kind:string, cost:string, receiptId:string, itemId:string, actor:string) {
    await client.query('INSERT INTO inventories(product_id) VALUES ($1) ON CONFLICT DO NOTHING',[productId]);
    const stock=(await client.query(`SELECT * FROM inventories WHERE product_id=$1 FOR UPDATE`,[productId])).rows[0];
    const priced=BigInt(stock.quantity_on_hand)-BigInt(stock.quarantine_quantity);
    if(priced<0n || (priced>0n && stock.average_unit_cost===null) || stock.version>=2147483647 ||
      BigInt(stock.quantity_on_hand)+BigInt(input.received)>2147483647n) throw new ConflictException('Tồn kho hoặc giá vốn hiện tại cần đối soát.');
    // The user-approved UC27 policy values only QC-accepted accessories. Reserved sellable stock is still valued.
    await client.query(`UPDATE inventories SET quantity_on_hand=quantity_on_hand+$2,
      quarantine_quantity=quarantine_quantity+$3,version=version+1,
      average_unit_cost=CASE WHEN $4::int=0 THEN average_unit_cost ELSE
        round((COALESCE(average_unit_cost,0)*(quantity_on_hand-quarantine_quantity)+$5::numeric*$4::int)/
          (quantity_on_hand-quarantine_quantity+$4::int),2) END WHERE product_id=$1`,
      [productId,input.received,input.rejected+input.pending,input.accepted,cost]);
    if(kind==='VEHICLE') {
      for(let index=0;index<input.vehicles.length;index++){
        const unit=input.vehicles[index];
        const created=(await client.query(`INSERT INTO vehicle_units(product_id,goods_receipt_item_id,frame_number,motor_number,battery_serial,status,actual_cost)
          VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,[productId,itemId,unit.frameNumber.trim(),unit.motorNumber?.trim()??null,
          unit.batterySerial?.trim()??null,unit.quality==='ACCEPTED'?'AVAILABLE':unit.quality==='PENDING'?'QC_PENDING':'UNSELLABLE',cost])).rows[0];
        await this.movement(client,productId,created.id,1,cost,receiptId,itemId,`receipt:${itemId}:unit:${index}`,actor);
      }
    } else await this.movement(client,productId,null,input.received,cost,receiptId,itemId,`receipt:${itemId}`,actor);
    await this.notifications.sync(client,productId);
  }
  private async movement(client:PoolClient,product:string,unit:string|null,quantity:number,cost:string,receipt:string,item:string,key:string,actor:string){
    await client.query(`INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,source_type,source_id,source_line_id,operation_key,actor_id)
      VALUES ($1,$2,'PURCHASE_RECEIPT',$3,$4,'GOODS_RECEIPT',$5,$6,$7,$8)`,[product,unit,quantity,cost,receipt,item,key,actor]);
  }
  async resolveQc(client:PoolClient,input:ResolveReceiptQcDto,productId:string,kind:string,cost:string){
    const stock=(await client.query('SELECT * FROM inventories WHERE product_id=$1 FOR UPDATE',[productId])).rows[0];
    if(!stock||stock.version>=2147483647||stock.quarantine_quantity<input.expectedPending||
      (stock.quantity_on_hand-stock.quarantine_quantity>0&&stock.average_unit_cost===null))throw new ConflictException('Tồn cách ly hoặc giá vốn cần đối soát.');
    if(kind==='VEHICLE'){
      if(input.vehicles.length!==input.accepted+input.rejected||new Set(input.vehicles.map(v=>v.id)).size!==input.vehicles.length||
        input.vehicles.filter(v=>v.quality==='ACCEPTED').length!==input.accepted)throw new ConflictException('Danh sách xe phải khớp kết quả QC.');
      const units=(await client.query(`SELECT v.id FROM vehicle_units v WHERE v.goods_receipt_item_id=$1 AND v.product_id=$2
        AND v.id=ANY($3::bigint[]) AND v.status='QC_PENDING' AND v.reserved_order_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.vehicle_unit_id=v.id AND m.movement_type='COUNT_RECOVERY' AND m.id=(SELECT max(m2.id) FROM stock_movements m2 WHERE m2.vehicle_unit_id=v.id))
        ORDER BY v.id FOR UPDATE OF v`,[input.itemId,productId,input.vehicles.map(v=>v.id)])).rows;
      if(units.length!==input.vehicles.length)throw new ConflictException('Xe không còn chờ QC trên dòng nhận này.');
      for(const v of input.vehicles)await client.query('UPDATE vehicle_units SET status=$2 WHERE id=$1',[v.id,v.quality==='ACCEPTED'?'AVAILABLE':'UNSELLABLE']);
    }else if(input.vehicles.length)throw new ConflictException('Phụ kiện không dùng số khung.');
    // QC changes sellability/valuation, not physical quantity. The immutable QC audit records the reclassification.
    await client.query(`UPDATE inventories SET quarantine_quantity=quarantine_quantity-$2,version=version+1,
      average_unit_cost=CASE WHEN $2::int=0 THEN average_unit_cost ELSE round(
        (COALESCE(average_unit_cost,0)*(quantity_on_hand-quarantine_quantity)+$3::numeric*$2::int)/
        (quantity_on_hand-quarantine_quantity+$2::int),2) END WHERE product_id=$1`,[productId,input.accepted,cost]);
    await this.notifications.sync(client,productId);
  }
}
