import {ConflictException,Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';
export interface CountStock {productId:string;sku:string;name:string;kind:string;systemQty:number;reservedQty:number;quarantineQty:number;inventoryVersion:number;units:Array<{id:string;frameNumber:string;status:string;reservedOrderId:string|null}>}
@Injectable()
export class InventoryCountSnapshotService {
 async capture(c:PoolClient,ids:string[],lock=false):Promise<CountStock[]>{
  // Do not lock vehicle rows after inventory: UC28 locks a selected unit before its inventory update.
  // A held inventory SHARE lock plus a fresh statement snapshot safely checks the pre-write state.
  if(lock)await c.query('SELECT product_id FROM inventories WHERE product_id=ANY($1::bigint[]) ORDER BY product_id FOR SHARE',[ids]);
  const rows=(await c.query<CountStock>(`SELECT p.id::text AS "productId",p.sku,p.name,p.product_kind AS kind,
   i.quantity_on_hand AS "systemQty",i.reserved_quantity AS "reservedQty",i.quarantine_quantity AS "quarantineQty",i.version AS "inventoryVersion",
   COALESCE((SELECT json_agg(json_build_object('id',v.id::text,'frameNumber',v.frame_number,'status',v.status,'reservedOrderId',v.reserved_order_id::text) ORDER BY v.id)
    FROM vehicle_units v WHERE v.product_id=p.id AND v.status IN ('AVAILABLE','RESERVED','QC_PENDING','UNSELLABLE')),'[]'::json) AS units
   FROM products p JOIN inventories i ON i.product_id=p.id WHERE p.id=ANY($1::bigint[]) ORDER BY p.id`,[ids])).rows;
  if(rows.length!==ids.length)throw new ConflictException('SKU chưa có sổ tồn kho; không thể chốt số liệu kiểm kê.');
  for(const row of rows){
   if(!['ACCESSORY','VEHICLE'].includes(row.kind)||row.reservedQty+row.quarantineQty>row.systemQty||row.inventoryVersion>=2147483647||
    (row.kind==='VEHICLE'&&(row.units.length!==row.systemQty||row.units.filter(v=>v.status==='RESERVED').length>row.reservedQty||row.units.filter(v=>['QC_PENDING','UNSELLABLE'].includes(v.status)).length!==row.quarantineQty))||
    (row.kind==='ACCESSORY'&&row.units.length))throw new ConflictException('Số lượng, giữ hàng hoặc serial cần đối soát trước khi kiểm kê.');
  }
  if(rows.reduce((sum,r)=>sum+r.units.length,0)>2000)throw new ConflictException('Chọn ít SKU hơn để đối chiếu serial trong một phiếu.');
  return rows;
 }
}
