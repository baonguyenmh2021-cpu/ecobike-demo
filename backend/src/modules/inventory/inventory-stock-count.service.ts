import {ConflictException,Injectable} from '@nestjs/common';
import type {PoolClient} from 'pg';
import {BusinessException,type BusinessErrorCode} from '../../common/exceptions/business.exception';
import {ErrorCode} from '../../common/enums/error-code.enum';
import {StockNotificationsService} from '../notifications/stock-notifications.service';
import type {CountApplicationPackage,CountPolicyIssue,StoredCountLine} from '../stock-counts/count-application.types';
type Stock={product_id:string;quantity_on_hand:number;reserved_quantity:number;quarantine_quantity:number;version:number;average_unit_cost:string|null};
type Unit={id:string;productId:string;frameNumber:string;status:string;reservedOrderId:string|null;actualCost:string|null};
type Planned={productId:string;delta:number;newQuarantine:number;surplusCost:string|null;lost:Unit[];recovered:Unit[];stock:Stock;line:StoredCountLine};
const money=(v:string|null|undefined)=>typeof v==='string'&&/^(?:0|[1-9]\d{0,15})\.\d{2}$/.test(v);
const proofUrl=(value:string|undefined)=>{try{const u=new URL(value??'');return u.protocol==='https:'&&!u.username&&!u.password}catch{return false}};
@Injectable()
export class InventoryStockCountService {
 constructor(private readonly notifications:StockNotificationsService){}
 async prepare(c:PoolClient,pack:CountApplicationPackage,lock=false){
  const ids=pack.snapshot.stocks.map(s=>s.productId);
  const stocks=(await c.query<Stock>(`SELECT i.product_id::text AS product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,version,average_unit_cost::text AS average_unit_cost FROM inventories i WHERE i.product_id=ANY($1::bigint[]) ORDER BY i.product_id ${lock?'FOR UPDATE':''}`,[ids])).rows;
  const units=(await c.query<Unit>(`SELECT v.id::text AS id,product_id::text AS "productId",frame_number AS "frameNumber",status,reserved_order_id::text AS "reservedOrderId",actual_cost::text AS "actualCost" FROM vehicle_units v WHERE product_id=ANY($1::bigint[]) AND status IN ('AVAILABLE','RESERVED','QC_PENDING','RETURN_QC','UNSELLABLE','LOST') ORDER BY v.id ${lock?'FOR UPDATE':''}`,[ids])).rows;
  const issues:CountPolicyIssue[]=[],plans:Planned[]=[];
  const issue=(productId:string,code:ErrorCode,message:string)=>{if(!issues.some(i=>i.productId===productId&&i.code===code))issues.push({productId,code,message})};
  for(const s of pack.snapshot.stocks){
   const stock=stocks.find(i=>i.product_id===s.productId),line=pack.items.find(i=>i.productId===s.productId);if(!stock||!line||stock.version!==s.inventoryVersion||stock.quantity_on_hand!==s.systemQty||stock.reserved_quantity!==s.reservedQty||stock.quarantine_quantity!==s.quarantineQty)throw new ConflictException('Snapshot tồn đã thay đổi.');
   if(line.actualReservedQty===undefined||line.actualQuarantineQty===undefined)issue(s.productId,ErrorCode.COUNT_CLASSIFICATION_REQUIRED,'Thiếu số đếm phân loại giữ/cách ly.');
   else if(line.actualReservedQty!==s.reservedQty||line.actualQuarantineQty!==s.quarantineQty||line.countedQty<s.reservedQty+s.quarantineQty)issue(s.productId,ErrorCode.COUNT_PROTECTED_STOCK,'Số đếm hàng giữ/cách ly không khớp.');
   const ledger=(await c.query('SELECT COALESCE(sum(signed_qty),0)::text AS quantity FROM stock_movements WHERE product_id=$1',[s.productId])).rows[0];
   if(BigInt(ledger.quantity)!==BigInt(stock.quantity_on_hand))issue(s.productId,ErrorCode.COUNT_LEDGER_MISMATCH,'Tồn đầu kỳ và sổ biến động cần đối soát.');
   const lost:Unit[]=[],recovered:Unit[]=[];let surplusCost:string|null=null;
   if(s.kind==='VEHICLE'){
    for(const original of s.units){const u=units.find(v=>v.id===original.id);if(!u||u.status!==original.status||u.frameNumber!==original.frameNumber||u.reservedOrderId!==original.reservedOrderId)throw new ConflictException('Serial trong snapshot đã thay đổi.');if(!line.frameNumbers.includes(original.frameNumber)){lost.push(u);if(u.status!=='AVAILABLE'||u.reservedOrderId!==null)issue(s.productId,ErrorCode.COUNT_PROTECTED_STOCK,'Xe thiếu đang giữ, đã xuất hoặc cách ly.');if(!money(u.actualCost))issue(s.productId,ErrorCode.COUNT_COST_REQUIRED,'Xe thiếu chưa có actual_cost đích danh.');}}
    const allowed=[...s.units,...(s.recoverableUnits??[])];if(line.frameNumbers.length!==line.countedQty||new Set(line.frameNumbers).size!==line.frameNumbers.length||line.frameNumbers.some(f=>!allowed.some(u=>u.frameNumber===f)))issue(s.productId,ErrorCode.COUNT_PROTECTED_STOCK,'Số khung không khớp số đếm hoặc sai SKU.');
    if(lost.length){if(!proofUrl(line.lossProofUrl)||line.reason.trim().length<5)issue(s.productId,ErrorCode.COUNT_LOSS_PROOF_REQUIRED,'Thiếu bằng chứng xác nhận thất thoát.');const active=(await c.query("SELECT 1 FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.vehicle_unit_id=ANY($1::bigint[]) AND o.status NOT IN ('CANCELED','COMPLETED','DELIVERED') LIMIT 1",[lost.map(u=>u.id)])).rowCount;if(active)issue(s.productId,ErrorCode.COUNT_PROTECTED_STOCK,'Xe thiếu còn liên kết đơn chưa hoàn tất.');}
    for(const original of s.recoverableUnits??[]){if(!line.frameNumbers.includes(original.frameNumber))continue;const u=units.find(v=>v.id===original.id),e=line.recoveredUnits?.find(v=>v.unitId===original.id);if(!u||u.status!=='LOST'||u.reservedOrderId!==null||u.frameNumber!==original.frameNumber||u.actualCost!==original.actualCost)throw new ConflictException('Xe LOST đã thay đổi.');recovered.push(u);
     const last=(await c.query('SELECT movement_type,source_type,source_id::text AS source_id,unit_cost::text AS cost FROM stock_movements WHERE vehicle_unit_id=$1 ORDER BY id DESC LIMIT 1',[u.id])).rows[0];
     const lossProof=last?.movement_type==='COUNT_LOSS'&&last?.source_type==='STOCK_COUNT'&&(await c.query("SELECT 1 FROM audit_logs a CROSS JOIN LATERAL jsonb_array_elements(a.after_json::jsonb->'unitChanges') v WHERE a.action='STOCK_COUNT_APPLIED' AND a.entity_id=$1 AND v->>'id'=$2 AND v->>'to'='LOST' LIMIT 1",[last.source_id,u.id])).rowCount;
     if(!e||!proofUrl(e.proofUrl)||e.reason.trim().length<5||!money(u.actualCost)||last?.cost!==u.actualCost||!lossProof)issue(s.productId,ErrorCode.COUNT_RECOVERY_PROOF_REQUIRED,'Thiếu hồ sơ thất thoát gốc hoặc xác minh xe tìm lại.');
    }
    if(line.countedQty!==s.systemQty-lost.length+recovered.length||line.countedQty<s.reservedQty+s.quarantineQty+recovered.length)issue(s.productId,ErrorCode.COUNT_PROTECTED_STOCK,'Tổng xe sau đối chiếu không bảo toàn hàng được bảo vệ.');
   }else{
    if(line.frameNumbers.length||line.recoveredUnits?.length)issue(s.productId,ErrorCode.COUNT_PROTECTED_STOCK,'Phụ kiện không dùng serial xe.');
    const delta=line.countedQty-s.systemQty;
    if(delta<0&&!money(stock.average_unit_cost))issue(s.productId,ErrorCode.COUNT_COST_REQUIRED,'Thiếu giá vốn bình quân hiện hành.');
    if(delta>0){const e=line.surplusEvidence;if(!e||e.surplusQty!==delta||e.snapshotId!==pack.snapshot.snapshotId||e.productId!==s.productId)issue(s.productId,ErrorCode.COUNT_ORIGIN_REQUIRED,'Hàng thừa chưa có hồ sơ đúng snapshot.');
     if(e?.origin==='OMITTED_RECEIPT')issue(s.productId,ErrorCode.COUNT_USE_UC27,'Cần xử lý nhập bị bỏ sót qua UC27.');
     if(e?.quality!=='ACCEPTED')issue(s.productId,ErrorCode.COUNT_QC_REQUIRED,'Chưa có QC đạt cho hàng thừa.');
     surplusCost=e?.unitCost??null;
     if(e?.costSource==='ACCOUNTANT'){const confirmed=pack.surplusCosts?.find(p=>p.productId===s.productId&&p.snapshotId===pack.snapshot.snapshotId&&p.surplusQty===delta);surplusCost=confirmed?.unitCost??null;}
     if(!money(surplusCost)||(stock.quantity_on_hand-stock.quarantine_quantity>0&&!money(stock.average_unit_cost)))issue(s.productId,ErrorCode.COUNT_COST_REQUIRED,'Thiếu căn cứ giá vốn hàng thừa hoặc tồn bán được cũ.');
    }
   }
   plans.push({productId:s.productId,delta:line.countedQty-s.systemQty,newQuarantine:stock.quarantine_quantity+recovered.length,surplusCost,lost,recovered,stock,line});
  }
  return {issues,plans};
 }
 assertReady(issues:CountPolicyIssue[]){if(issues.length)throw new BusinessException(issues[0].code as BusinessErrorCode);}
 async recoveryQc(c:PoolClient,countId:string,unitId:string,version:number,accepted:boolean){
  const hint=(await c.query('SELECT product_id::text AS id FROM vehicle_units WHERE id=$1',[unitId])).rows[0];if(!hint)throw new ConflictException('Không tìm thấy serial tìm lại.');
  const stock=(await c.query('SELECT * FROM inventories WHERE product_id=$1 FOR UPDATE',[hint.id])).rows[0],unit=(await c.query('SELECT id,product_id,status,reserved_order_id,actual_cost::text AS cost FROM vehicle_units WHERE id=$1 FOR UPDATE',[unitId])).rows[0];
  const last=(await c.query('SELECT movement_type,source_type,source_id::text AS source,unit_cost::text AS cost FROM stock_movements WHERE vehicle_unit_id=$1 ORDER BY id DESC LIMIT 1',[unitId])).rows[0];
  if(!stock||stock.version!==version||stock.version>=2147483647||stock.quarantine_quantity<1||!unit||unit.status!=='QC_PENDING'||unit.reserved_order_id!==null||last?.movement_type!=='COUNT_RECOVERY'||last?.source_type!=='STOCK_COUNT'||last?.source!==countId||last.cost!==unit.cost)throw new ConflictException('Nguồn QC tìm lại, serial hoặc phiên bản tồn đã thay đổi.');
  await c.query('UPDATE vehicle_units SET status=$2 WHERE id=$1',[unitId,accepted?'AVAILABLE':'UNSELLABLE']);
  const after=(await c.query('UPDATE inventories SET quarantine_quantity=quarantine_quantity-$2,version=version+1 WHERE product_id=$1 RETURNING version,quantity_on_hand,quarantine_quantity',[hint.id,accepted?1:0])).rows[0];await this.notifications.sync(c,hint.id);
  return {productId:hint.id,unitId,status:accepted?'AVAILABLE':'UNSELLABLE',inventoryVersion:after.version,quantityOnHand:after.quantity_on_hand,quarantineQuantity:after.quarantine_quantity};
 }
 async post(c:PoolClient,countId:string,actor:string,plans:Planned[],rows:Array<{id:string;productId:string;vehicleUnitId:string|null}>){
  const inventories:Array<Record<string,unknown>>=[],unitChanges:Array<Record<string,unknown>>=[],movements:Array<Record<string,unknown>>=[];
  for(const p of plans){
   for(const u of p.lost){await c.query("UPDATE vehicle_units SET status='LOST' WHERE id=$1",[u.id]);unitChanges.push({id:u.id,productId:p.productId,from:u.status,to:'LOST',actualCost:u.actualCost});}
   for(const u of p.recovered){await c.query("UPDATE vehicle_units SET status='QC_PENDING' WHERE id=$1",[u.id]);unitChanges.push({id:u.id,productId:p.productId,from:'LOST',to:'QC_PENDING',actualCost:u.actualCost});}
   const after=(await c.query(`UPDATE inventories SET quantity_on_hand=quantity_on_hand+$2,quarantine_quantity=$3,version=version+1,
    average_unit_cost=CASE WHEN $4::numeric IS NULL THEN average_unit_cost ELSE round((COALESCE(average_unit_cost,0)*(quantity_on_hand-quarantine_quantity)+$2::numeric*$4::numeric)/(quantity_on_hand-quarantine_quantity+$2),2) END
    WHERE product_id=$1 RETURNING quantity_on_hand AS "quantityOnHand",reserved_quantity AS "reservedQuantity",quarantine_quantity AS "quarantineQuantity",version,average_unit_cost::text AS "averageUnitCost"`,[p.productId,p.delta,p.newQuarantine,p.surplusCost])).rows[0];
   const append=async(unit:Unit|null,quantity:number,cost:string,type:string)=>{const line=rows.find(r=>r.productId===p.productId&&r.vehicleUnitId===(unit?.id??null));if(!line)throw new ConflictException('Thiếu dòng kiểm kê nguồn.');const key='stock-count:'+countId+':line:'+line.id;const move=(await c.query(`INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,source_type,source_id,source_line_id,operation_key,actor_id)
    VALUES ($1,$2,$3,$4,$5,'STOCK_COUNT',$6,$7,$8,$9) RETURNING id::text AS id`,[p.productId,unit?.id??null,type,quantity,cost,countId,line.id,key,actor])).rows[0];movements.push({id:move.id,productId:p.productId,vehicleUnitId:unit?.id??null,quantity,unitCost:cost,lineId:line.id,operationKey:key});};
   if(p.lost.length||p.recovered.length){for(const u of p.lost)await append(u,-1,u.actualCost!,'COUNT_LOSS');for(const u of p.recovered)await append(u,1,u.actualCost!,'COUNT_RECOVERY');}
   else if(p.delta!==0)await append(null,p.delta,p.delta>0?p.surplusCost!:p.stock.average_unit_cost!,p.delta>0?'COUNT_SURPLUS':'COUNT_LOSS');
   inventories.push({productId:p.productId,before:p.stock,after});await this.notifications.sync(c,p.productId);
  }
  return {inventories,unitChanges,movements,appliedAt:(await c.query('SELECT clock_timestamp() AS at')).rows[0].at};
 }
}
