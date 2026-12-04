import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {createHash,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {InventoryCountSnapshotService,type CountStock} from '../inventory/inventory-count-snapshot.service';
import {StockCountApprovalRequestsService} from '../approvals/stock-count-approval-requests.service';
import {InventoryStockCountService} from '../inventory/inventory-stock-count.service';
import {ApplyCountDto,ConfirmCountCostDto,CountDecisionDto,CountLineDto,CountRecoveryQcDto,CountSnapshotDto,CreateCountDto,SubmitCountDto,SurplusQcProofDto} from './stock-counts.dto';
import type {CountApplicationPackage,StoredCountLine,SurplusEvidence,ConfirmedCountCost} from './count-application.types';
import {BusinessException} from '../../common/exceptions/business.exception';
import {ErrorCode} from '../../common/enums/error-code.enum';
function canonical(v:unknown):unknown {if(Array.isArray(v))return v.map(canonical);if(v!==null&&typeof v==='object')return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,value])=>[k,canonical(value)]));return v;}
const fingerprint=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
@Injectable()
export class StockCountsService {
 constructor(private readonly tx:TransactionService,private readonly inventory:InventoryCountSnapshotService,private readonly approvals:StockCountApprovalRequestsService,private readonly adjustments:InventoryStockCountService){}
 private async employee(c:PoolClient,actor:string,lock=false){if(!(await c.query(`SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' ${lock?'FOR SHARE':''}`,[actor])).rowCount)throw new ForbiddenException('Nhân viên không còn hoạt động.');}
 private read<T>(actor:string,work:(c:PoolClient)=>Promise<T>){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.employee(c,actor);return work(c)});}
 private ids(ids:string[]){if(new Set(ids).size!==ids.length||ids.some(id=>BigInt(id)>9223372036854775807n))throw new BadRequestException('SKU trùng hoặc ID không hợp lệ.');return [...ids].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1);}
 private async role(c:PoolClient,actor:string,role:string,lock=false){if(!(await c.query(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id JOIN employees e ON e.user_id=u.id WHERE u.id=$1 AND u.status='ACTIVE' AND r.code=$2 AND e.status='ACTIVE' ${lock?'FOR SHARE OF u,r,e':''}`,[actor,role])).rowCount)throw new ForbiddenException('Vai trò hoặc trạng thái nhân sự không cho phép thao tác.');}
 private owner(c:PoolClient,actor:string,lock=false){return this.role(c,actor,'OWNER',lock);}
 private ownerRead<T>(actor:string,work:(c:PoolClient)=>Promise<T>){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.owner(c,actor);return work(c)});}
 async ownerAccess(actor:string){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');const r=(await c.query("SELECT r.code FROM users u JOIN roles r ON r.id=u.role_id JOIN employees e ON e.user_id=u.id WHERE u.id=$1 AND u.status='ACTIVE' AND e.status='ACTIVE'",[actor])).rows[0];return {canDecide:r?.code==='OWNER',canConfirmCost:r?.code==='ACCOUNTANT'};});}
 private operation(actor:string,key:string,payload:unknown,work:(c:PoolClient)=>Promise<Record<string,unknown>>,authority:'OWNER'|'ACCOUNTANT'|'WAREHOUSE_STAFF'|null=null){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
  const operationKey='UC30:'+key.toLowerCase(),hash=fingerprint({actor,payload});
  return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);if(authority)await this.role(c,actor,authority,true);else await this.employee(c,actor,true);
   const prior=(await c.query("SELECT after_json FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1",[operationKey])).rows[0]?.after_json;
   if(prior){if(prior.fingerprint!==hash)throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');return prior.result;}
   const result=await work(c);await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES ($1,'STOCK_COUNT_OPERATION','stock_counts',$2,$3::jsonb)",[actor,result.id??null,JSON.stringify({operationKey,fingerprint:hash,payload,result})]);return result;
  });
 }
 async options(actor:string,q:string,page:number){return this.read(actor,async c=>({... (await c.query(`WITH matches AS (SELECT p.id,p.sku,p.name,p.product_kind FROM products p JOIN inventories i ON i.product_id=p.id WHERE strpos(lower(p.sku||' '||p.name),lower($1))>0)
  SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (SELECT m.id::text AS id,m.sku,m.name,m.product_kind AS kind FROM matches m ORDER BY m.id DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS products FROM matches`,[q,(page-1)*20])).rows[0],page,pageSize:20}));}
 async snapshot(actor:string,input:CountSnapshotDto,key:string){const ids=this.ids(input.productIds);return this.operation(actor,key,{action:'SNAPSHOT',productIds:ids},async c=>({snapshotId:randomUUID(),capturedAt:(await c.query('SELECT clock_timestamp() AS at')).rows[0].at,stocks:await this.inventory.capture(c,ids)}));}
 private async originalSnapshot(c:PoolClient,actor:string,id:string){
  const r=(await c.query("SELECT after_json->'result' AS result FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND user_id=$1 AND after_json->'payload'->>'action'='SNAPSHOT' AND after_json->'result'->>'snapshotId'=$2 ORDER BY id DESC LIMIT 1",[actor,id])).rows[0]?.result;
  if(!r)throw new ConflictException('Không tìm thấy snapshot do bạn chốt.');return r as {snapshotId:string;capturedAt:string;stocks:CountStock[]};
 }
 private async validateSource(c:PoolClient,stocks:CountStock[]){const current=await this.inventory.capture(c,stocks.map(s=>s.productId),true);if(fingerprint(current)!==fingerprint(stocks))throw new ConflictException('Tồn hoặc serial đã thay đổi; cần chốt snapshot và kiểm đếm lại.');}
 private url(value:string){try{const u=new URL(value);if(u.protocol==='https:'&&!u.username&&!u.password)return u.toString()}catch{}throw new BadRequestException('Bằng chứng phải là liên kết HTTPS không chứa thông tin đăng nhập.');}
 private reason(value:string){const v=value.trim();if(v.length<5||/[\x00-\x1f\x7f]/.test(v))throw new BadRequestException('Cần lý do hợp lệ từ 5 ký tự.');return v;}
 private expectedRows(stocks:CountStock[],items:StoredCountLine[]){return stocks.flatMap(s=>{const l=items.find(i=>i.productId===s.productId);if(!l)throw new ConflictException('Thiếu quan sát gốc.');return [{productId:s.productId,vehicleUnitId:null,systemQty:s.systemQty,countedQty:l.countedQty,inventoryVersion:s.inventoryVersion,reason:l.reason},...s.units.map(u=>({productId:s.productId,vehicleUnitId:u.id,systemQty:1,countedQty:l.frameNumbers.includes(u.frameNumber)?1:0,inventoryVersion:s.inventoryVersion,reason:l.reason})),...(s.recoverableUnits??[]).filter(u=>l.frameNumbers.includes(u.frameNumber)).map(u=>({productId:s.productId,vehicleUnitId:u.id,systemQty:0,countedQty:1,inventoryVersion:s.inventoryVersion,reason:l.reason}))]});}
 async surplusQc(actor:string,input:SurplusQcProofDto,key:string){
  this.ids([input.productId]);if(input.sourceId)this.ids([input.sourceId]);const reason=this.reason(input.reason),proofUrl=this.url(input.proofUrl);
  return this.operation(actor,key,{action:'SURPLUS_QC',...input,reason,proofUrl},async c=>{
   const snapshot=await this.originalSnapshot(c,actor,input.snapshotId);await this.validateSource(c,snapshot.stocks);const s=snapshot.stocks.find(v=>v.productId===input.productId);if(!s||s.kind!=='ACCESSORY')throw new BadRequestException('QC hàng thừa chỉ áp dụng đúng SKU phụ kiện trong snapshot.');
   let unitCost:string|null=null;
   if(input.costSource==='RECEIPT'||input.costSource==='MOVEMENT'){
    if(!input.sourceId)throw new BadRequestException('Cần mã chứng từ giá vốn gốc.');
    const source=(await c.query(input.costSource==='RECEIPT'?'SELECT product_id::text AS product,actual_unit_cost::text AS cost,accepted_qty AS quantity FROM goods_receipt_items WHERE id=$1':'SELECT product_id::text AS product,unit_cost::text AS cost,abs(signed_qty::bigint) AS quantity FROM stock_movements WHERE id=$1',[input.sourceId])).rows[0];
    if(!source||source.product!==s.productId||source.cost===null||source.quantity<input.surplusQty)throw new ConflictException('Chứng từ không đủ căn cứ nguồn gốc, số lượng hoặc giá vốn cho hàng thừa.');unitCost=source.cost;
   }else if(input.sourceId)throw new BadRequestException('Loại nguồn này không nhận mã phiếu nhập hoặc biến động.');
   return {proofId:randomUUID(),snapshotId:input.snapshotId,productId:s.productId,surplusQty:input.surplusQty,origin:input.origin,quality:input.quality,costSource:input.costSource,sourceId:input.sourceId??null,unitCost,proofUrl,reason,checkerId:actor,checkedAt:(await c.query('SELECT clock_timestamp() AS at')).rows[0].at};
  },'WAREHOUSE_STAFF');
 }
 private async surplusProof(c:PoolClient,actor:string,id:string,snapshotId:string,productId:string,quantity:number){
  const row=(await c.query("SELECT user_id::text AS actor,after_json->'result' AS result FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND after_json->'payload'->>'action'='SURPLUS_QC' AND after_json->'result'->>'proofId'=$1 ORDER BY id DESC LIMIT 1",[id])).rows[0],p=row?.result as SurplusEvidence|undefined;
  if(!p||row.actor!==actor||p.checkerId!==actor||p.snapshotId!==snapshotId||p.productId!==productId||p.surplusQty!==quantity)throw new ConflictException('Bằng chứng QC/nguồn gốc không khớp người kiểm, snapshot, SKU hoặc số lượng.');return p;
 }
 private async submissionPackage(c:PoolClient,countId:string,creator:string,original:CountApplicationPackage):Promise<CountApplicationPackage>{
  const costs:ConfirmedCountCost[]=[];
  for(const line of original.items){if(!line.surplusProofId&&!line.surplusEvidence)continue;const stock=original.snapshot.stocks.find(s=>s.productId===line.productId)!;
   if(!line.surplusProofId)throw new ConflictException('Thiếu mã bằng chứng QC.');
   const qc=await this.surplusProof(c,creator,line.surplusProofId,original.snapshot.snapshotId,line.productId,line.countedQty-stock.systemQty);if(fingerprint(qc)!==fingerprint(line.surplusEvidence))throw new ConflictException('Bằng chứng QC không khớp gói gốc.');
   if(qc.costSource==='ACCOUNTANT'){
    const records=(await c.query("SELECT user_id::text AS actor,after_json->'result' AS result FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND entity_id=$1 AND after_json->'payload'->>'action'='COST_CONFIRM' AND after_json->'result'->>'productId'=$2 ORDER BY id",[countId,line.productId])).rows;
    if(records.length>1)throw new ConflictException('Có nhiều xác nhận giá vốn cần đối soát.');
    if(records.length){const p=records[0].result as ConfirmedCountCost;if(records[0].actor!==p.accountantId||p.countId!==countId||p.snapshotId!==qc.snapshotId||p.surplusQty!==qc.surplusQty)throw new ConflictException('Xác nhận kế toán không khớp phiếu.');costs.push(p);}
   }
  }
  return {snapshot:original.snapshot,items:original.items,...(costs.length?{surplusCosts:costs}:{})};
 }
 private authorityRead<T>(actor:string,role:string,work:(c:PoolClient)=>Promise<T>){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.role(c,actor,role);return work(c)});}
 async costList(actor:string,page:number){return this.authorityRead(actor,'ACCOUNTANT',async c=>({... (await c.query(`WITH matches AS (SELECT s.id,s.code,s.version,s.counted_at FROM stock_counts s WHERE s.status='DRAFT' AND EXISTS(SELECT 1 FROM stock_count_items i WHERE i.stock_count_id=s.id AND i.vehicle_unit_id IS NULL AND i.counted_qty>i.system_qty)) SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (SELECT m.id::text AS id,m.code,m.version,m.counted_at AS "countedAt" FROM matches m ORDER BY m.id DESC LIMIT 20 OFFSET $1) r),'[]'::json) AS counts FROM matches`,[(page-1)*20])).rows[0],page,pageSize:20}));}
 async costDetail(actor:string,id:string){return this.authorityRead(actor,'ACCOUNTANT',async c=>{const count=await this.load(c,id),original=await this.creationProof(c,count),pack=await this.submissionPackage(c,id,count.createdBy,original);return {id,code:count.code,status:count.status,version:count.version,package:pack}});}
 async confirmCost(actor:string,id:string,input:ConfirmCountCostDto,key:string){
  this.ids([input.productId]);const reason=this.reason(input.reason),proofUrl=this.url(input.proofUrl);
  return this.operation(actor,key,{action:'COST_CONFIRM',id,...input,reason,proofUrl},async c=>{
   const count=await this.load(c,id,true);if(count.status!=='DRAFT'||count.version!==input.expectedVersion)throw new ConflictException('Chỉ xác nhận giá vốn trên đúng phiên bản nháp.');
   const original=await this.creationProof(c,count);await this.validateSource(c,original.snapshot.stocks);
   const pack=await this.submissionPackage(c,id,count.createdBy,original),line=pack.items.find(l=>l.productId===input.productId),stock=pack.snapshot.stocks.find(s=>s.productId===input.productId);
   if(!line||!stock||stock.kind!=='ACCESSORY'||line.countedQty<=stock.systemQty||line.surplusEvidence?.costSource!=='ACCOUNTANT'||line.surplusEvidence.quality!=='ACCEPTED'||line.surplusEvidence.origin!=='RECONCILIATION')throw new ConflictException('Dòng chưa có nguồn gốc/QC phù hợp để kế toán xác nhận.');
   if(pack.surplusCosts?.some(p=>p.productId===input.productId))throw new ConflictException('Dòng đã có xác nhận giá vốn bất biến; cần lập lại phiếu nếu phải sửa.');
   const unitCost=(await c.query('SELECT $1::numeric(18,2)::text AS cost',[input.unitCost])).rows[0].cost;
   return {id,proofId:randomUUID(),countId:id,snapshotId:pack.snapshot.snapshotId,productId:input.productId,surplusQty:line.countedQty-stock.systemQty,unitCost,proofUrl,reason,accountantId:actor,confirmedAt:(await c.query('SELECT clock_timestamp() AS at')).rows[0].at};
  },'ACCOUNTANT');
 }
 async create(actor:string,input:CreateCountDto,key:string){
  this.ids(input.items.map(i=>i.productId));
  return this.operation(actor,key,{action:'CREATE',...input},async c=>{
   const snapshot=await this.originalSnapshot(c,actor,input.snapshotId);await this.validateSource(c,snapshot.stocks);
   if(snapshot.stocks.length!==input.items.length)throw new BadRequestException('Số đếm phải đủ các SKU trong snapshot.');
   const lines=snapshot.stocks.map(s=>{const line=input.items.find(i=>i.productId===s.productId);if(!line||line.expectedInventoryVersion!==s.inventoryVersion)throw new ConflictException('Phiên bản kiểm kê không khớp snapshot.');
    const reason=line.reason.trim(),frames=line.frameNumbers.map(f=>f.trim());if(/[\x00-\x1f\x7f]/.test(reason+frames.join(''))||frames.some(f=>!f)||new Set(frames).size!==frames.length)throw new BadRequestException('Lý do hoặc danh sách số khung không hợp lệ.');
    if(line.countedQty!==s.systemQty&&reason.length<5)throw new BadRequestException('Chênh lệch phải có lý do ít nhất 5 ký tự.');
    if((line.actualReservedQty===undefined)!==(line.actualQuarantineQty===undefined)||line.actualReservedQty!==undefined&&line.actualReservedQty+line.actualQuarantineQty!>line.countedQty)throw new BadRequestException('Phân loại thực đếm phải đầy đủ và không vượt tổng thực đếm.');
    const known=[...s.units,...(s.recoverableUnits??[])];if(s.kind==='ACCESSORY'&&(frames.length||line.recoveredUnits?.length)||s.kind==='VEHICLE'&&(frames.length!==line.countedQty||frames.some(f=>!known.some(u=>u.frameNumber===f))))throw new BadRequestException('Số đếm và số khung phải khớp đúng SKU trong snapshot.');
    if(line.lossProofUrl)this.url(line.lossProofUrl);if(line.recoveredUnits){this.ids(line.recoveredUnits.map(u=>u.unitId));for(const u of line.recoveredUnits){this.url(u.proofUrl);this.reason(u.reason);if(!(s.recoverableUnits??[]).some(v=>v.id===u.unitId&&frames.includes(v.frameNumber)))throw new BadRequestException('Bằng chứng tìm lại phải khớp serial LOST thực đếm.');}}
    return {...line,reason,frameNumbers:frames};});
   for(const line of lines){if(line.surplusProofId){const s=snapshot.stocks.find(s=>s.productId===line.productId)!;if(s.kind!=='ACCESSORY'||line.countedQty<=s.systemQty)throw new BadRequestException('Bằng chứng hàng thừa không phù hợp dòng kiểm kê.');(line as StoredCountLine).surplusEvidence=await this.surplusProof(c,actor,line.surplusProofId,snapshot.snapshotId,s.productId,line.countedQty-s.systemQty);}}
   const count=(await c.query(`INSERT INTO stock_counts(code,status,counted_at,created_by) VALUES ($1,'DRAFT',$2,$3) RETURNING id::text AS id,code,status,version`,['SC-'+randomUUID(),snapshot.capturedAt,actor])).rows[0];
   for(const s of snapshot.stocks){const line=lines.find(l=>l.productId===s.productId)!;
    await c.query('INSERT INTO stock_count_items(stock_count_id,product_id,system_qty,counted_qty,discrepancy_reason,inventory_version) VALUES ($1,$2,$3,$4,$5,$6)',[count.id,s.productId,s.systemQty,line.countedQty,line.reason,s.inventoryVersion]);
    for(const u of s.units)await c.query('INSERT INTO stock_count_items(stock_count_id,product_id,vehicle_unit_id,system_qty,counted_qty,discrepancy_reason,inventory_version) VALUES ($1,$2,$3,1,$4,$5,$6)',[count.id,s.productId,u.id,line.frameNumbers.includes(u.frameNumber)?1:0,line.reason,s.inventoryVersion]);
    for(const u of (s.recoverableUnits??[]).filter(u=>line.frameNumbers.includes(u.frameNumber)))await c.query('INSERT INTO stock_count_items(stock_count_id,product_id,vehicle_unit_id,system_qty,counted_qty,discrepancy_reason,inventory_version) VALUES ($1,$2,$3,0,1,$4,$5)',[count.id,s.productId,u.id,line.reason,s.inventoryVersion]);
   }
   return {...count,snapshot,items:lines};
  });
 }
 private async load(c:PoolClient,id:string,lock=false){
  const row=(await c.query(`SELECT id::text AS id,code,status,counted_at AS "countedAt",created_by::text AS "createdBy",approved_by::text AS "approvedBy",version FROM stock_counts WHERE id=$1 ${lock?'FOR UPDATE':''}`,[id])).rows[0];if(!row)throw new NotFoundException('Không tìm thấy phiếu kiểm kê.');
  const items=(await c.query(`SELECT l.id::text AS id,l.product_id::text AS "productId",p.sku,p.name,p.product_kind AS kind,l.vehicle_unit_id::text AS "vehicleUnitId",v.frame_number AS "frameNumber",l.system_qty AS "systemQty",l.counted_qty AS "countedQty",l.inventory_version AS "inventoryVersion",l.discrepancy_reason AS reason FROM stock_count_items l JOIN products p ON p.id=l.product_id LEFT JOIN vehicle_units v ON v.id=l.vehicle_unit_id WHERE l.stock_count_id=$1 ORDER BY l.id`,[id])).rows;
  const proof=(await c.query("SELECT after_json->'result' AS result FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND entity_id=$1 AND after_json->'payload'->>'action'='CREATE' ORDER BY id DESC LIMIT 1",[id])).rows[0]?.result;
  for(const item of items){if(item.vehicleUnitId){const source=proof?.snapshot?.stocks?.find((s:CountStock)=>s.productId===item.productId);const frozen=[...(source?.units??[]),...(source?.recoverableUnits??[])].find((u:CountStock['units'][number])=>u.id===item.vehicleUnitId);item.frameNumber=frozen?.frameNumber??null;}}
  const approval=(await c.query("SELECT a.id::text AS id,a.status,a.requested_version AS version,a.request_payload->>'authority' AS authority,a.reason,a.approver_id::text AS \"approverId\",a.decided_at AS \"decidedAt\" FROM approval_requests a WHERE a.ref_type='stock_counts' AND a.ref_id=$1 AND a.approval_type='STOCK_COUNT' ORDER BY a.id DESC LIMIT 1",[id])).rows[0]??null;
  return {...row,items,approval,proofAvailable:Boolean(proof)};
 }
 async detail(actor:string,id:string){return this.read(actor,async c=>{const count=await this.load(c,id);try{const original=await this.creationProof(c,count),pack=await this.submissionPackage(c,id,count.createdBy,original);let recoveryQc:Array<Record<string,unknown>>=[];
  if(count.status==='APPLIED'){const r=await this.countRequest(c,id),p=await this.submittedProof(c,count,r),applied=await this.applicationProof(c,count,r,p),ids=applied.unitChanges.filter((u:{from:string;to:string})=>u.from==='LOST'&&u.to==='QC_PENDING').map((u:{id:string})=>u.id);if(ids.length)recoveryQc=(await c.query('SELECT v.id::text AS "unitId",v.product_id::text AS "productId",v.frame_number AS "frameNumber",v.status,i.version AS "inventoryVersion" FROM vehicle_units v JOIN inventories i ON i.product_id=v.product_id WHERE v.id=ANY($1::bigint[]) ORDER BY v.id',[ids])).rows;}
  return {...count,originalProofValid:true,package:pack,recoveryQc};
 }catch(error){if(!(error instanceof ConflictException))throw error;return {...count,originalProofValid:false,package:null,recoveryQc:[]};}});}
 async list(actor:string,status:string,page:number){return this.read(actor,async c=>({... (await c.query(`WITH matches AS (SELECT id,code,status,counted_at,version FROM stock_counts WHERE $1::text='' OR status=$1)
  SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (SELECT m.id::text AS id,m.code,m.status,m.counted_at AS "countedAt",m.version FROM matches m ORDER BY m.id DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS counts FROM matches`,[status,(page-1)*20])).rows[0],page,pageSize:20}));}
 private async creationProof(c:PoolClient,before:Awaited<ReturnType<StockCountsService['load']>>){
  const record=(await c.query("SELECT after_json->'result' AS result FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND user_id=$1 AND entity_id=$2 AND after_json->'payload'->>'action'='CREATE' ORDER BY id DESC LIMIT 1",[before.createdBy,before.id])).rows[0]?.result;
  if(!record||record.id!==before.id||record.code!==before.code||!record.snapshot?.snapshotId||!Array.isArray(record.items)||!Array.isArray(record.snapshot.stocks))throw new ConflictException('Phiếu thiếu bằng chứng lập gốc.');
  const original=record as {id:string;code:string;version:number;snapshot:{snapshotId:string;capturedAt:string;stocks:CountStock[]};items:StoredCountLine[]};
  const snapshot=await this.originalSnapshot(c,before.createdBy,original.snapshot.snapshotId);
  if(fingerprint(snapshot)!==fingerprint(original.snapshot)||new Date(before.countedAt).getTime()!==new Date(snapshot.capturedAt).getTime())throw new ConflictException('Snapshot không khớp bằng chứng gốc.');
  const expected=this.expectedRows(snapshot.stocks,original.items);
  const actual=before.items.map(({productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}:Record<string,unknown>)=>({productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}));
  if(fingerprint(expected)!==fingerprint(actual))throw new ConflictException('Dòng kiểm kê không khớp bằng chứng lập gốc.');
  return original;
 }
 private async countRequest(c:PoolClient,id:string,lock=false){
  const rows=(await c.query(`SELECT a.id::text AS id,a.status,a.requested_by::text AS "requestedBy",a.approver_id::text AS "approverId",a.requested_version AS version,a.request_payload AS payload,a.requested_amount::text AS amount,a.reason,a.decided_at AS "decidedAt",a.expires_at AS "expiresAt" FROM approval_requests a WHERE a.ref_type='stock_counts' AND a.ref_id=$1 AND a.approval_type='STOCK_COUNT' ORDER BY a.id ${lock?'FOR UPDATE':''}`,[id])).rows;
  if(rows.length!==1)throw new ConflictException('Phiếu phải có đúng một yêu cầu duyệt kiểm kê.');return rows[0];
 }
 private async submittedProof(c:PoolClient,count:Awaited<ReturnType<StockCountsService['load']>>,request:Awaited<ReturnType<StockCountsService['countRequest']>>){
  const original=await this.creationProof(c,count),pack=await this.submissionPackage(c,count.id,count.createdBy,original),submitted=(await c.query("SELECT after_json FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND user_id=$1 AND entity_id=$2 AND after_json->'payload'->>'action'='SUBMIT' ORDER BY id DESC LIMIT 1",[count.createdBy,count.id])).rows[0]?.after_json;
  const normalized=(items:Array<Record<string,unknown>>)=>items.map(({id,productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason})=>({id,productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}));
  if(!submitted||request.requestedBy!==count.createdBy||request.amount!==null||request.payload?.authority!=='OWNER'||request.payload?.approvalUseCase!=='UC30'||request.payload?.version!==request.version||
   request.version!==original.version+1||submitted.payload.id!==count.id||submitted.payload.expectedVersion!==original.version||submitted.result?.id!==count.id||submitted.result.approvalId!==request.id||submitted.result.version!==request.version||submitted.result.status!=='SUBMITTED'||
   submitted.result.before?.createdBy!==count.createdBy||submitted.result.before?.code!==count.code||submitted.result.before?.version!==original.version||
   !request.payload?.package||fingerprint(request.payload.package)!==fingerprint({snapshot:pack.snapshot,items:pack.items,...(pack.surplusCosts?{surplusCosts:pack.surplusCosts}:{})})||!Array.isArray(submitted.result.before?.items)||fingerprint(normalized(submitted.result.before.items))!==fingerprint(normalized(count.items)))throw new ConflictException('Yêu cầu không khớp bằng chứng trình duyệt gốc.');
  if(request.status==='SUBMITTED'){if(count.status!=='SUBMITTED'||count.version!==request.version||count.approvedBy!==null||request.approverId!==null||request.decidedAt!==null)throw new ConflictException('Trạng thái trình duyệt không khớp.');}
  else await this.finalDecisionProof(c,count,request,pack);
  return pack;
 }
 private async applicationProof(c:PoolClient,count:Awaited<ReturnType<StockCountsService['load']>>,r:Awaited<ReturnType<StockCountsService['countRequest']>>,pack:CountApplicationPackage){
  const logs=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='STOCK_COUNT_APPLIED' AND entity='stock_counts' AND entity_id=$1 ORDER BY id",[count.id])).rows;
  if(logs.length!==1)throw new ConflictException('Thiếu hoặc trùng bằng chứng áp dụng kiểm kê.');const p=logs[0].after_json;
  if(p.id!==count.id||p.approvalId!==r.id||p.appliedBy!==logs[0].actor||p.approvedBy!==r.approverId||p.version!==r.version+2||p.version!==count.version||p.approvedVersion!==r.version+1||p.packageFingerprint!==fingerprint(pack)||!Array.isArray(p.movements)||!Array.isArray(p.inventories)||!Array.isArray(p.unitChanges))throw new ConflictException('Bằng chứng áp dụng không khớp quyết định và gói gốc.');
  const moves=(await c.query(`SELECT m.id::text AS id,product_id::text AS "productId",vehicle_unit_id::text AS "vehicleUnitId",signed_qty AS quantity,unit_cost::text AS "unitCost",source_line_id::text AS "lineId",operation_key AS "operationKey" FROM stock_movements m WHERE source_type='STOCK_COUNT' AND source_id=$1 ORDER BY m.id`,[count.id])).rows;
  if(fingerprint(moves)!==fingerprint(p.movements))throw new ConflictException('Sổ biến động không khớp bằng chứng áp dụng.');return p;
 }
 private applicationResult(p:Record<string,unknown>){const {packageFingerprint:_fingerprint,movements,...visible}=p;return {...visible,movements:(movements as Array<Record<string,unknown>>).map(({operationKey:_key,...row})=>row)};}
 private async finalDecisionProof(c:PoolClient,count:Awaited<ReturnType<StockCountsService['load']>>,request:Awaited<ReturnType<StockCountsService['countRequest']>>,pack:CountApplicationPackage){
  const decision=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND entity_id=$1 AND after_json->'payload'->>'action' IN ('DECISION','APPROVE_AND_APPLY') ORDER BY id DESC LIMIT 1",[count.id])).rows[0],d=decision?.after_json;
  if(!decision||!['APPROVED','REJECTED'].includes(request.status)||decision.actor!==request.approverId||decision.actor===request.requestedBy||d.payload?.decision!==request.status||d.payload.reason!==request.reason||d.payload.expectedRequestVersion!==request.version||d.payload.expectedVersion!==request.version||d.result?.approvalId!==request.id||d.result.id!==count.id||(d.result.approvedVersion??d.result.version)!==request.version+1||count.approvedBy!==(request.status==='APPROVED'?request.approverId:null)||!request.decidedAt||new Date(d.result.decidedAt).getTime()!==new Date(request.decidedAt).getTime())throw new ConflictException('Thiếu bằng chứng quyết định độc lập.');
  if(count.status==='APPLIED'&&request.status==='APPROVED')await this.applicationProof(c,count,request,pack);
  else if(count.status!==request.status||count.version!==request.version+1)throw new ConflictException('Trạng thái phiếu không khớp quyết định.');
 }
 async ownerList(actor:string,status:string,page:number){return this.ownerRead(actor,async c=>({... (await c.query(`WITH matches AS (SELECT s.id,s.code,s.status AS "countStatus",s.version,s.counted_at,a.id AS "approvalId",a.status FROM stock_counts s JOIN LATERAL (SELECT x.id,x.status FROM approval_requests x WHERE x.ref_type='stock_counts' AND x.ref_id=s.id AND x.approval_type='STOCK_COUNT' ORDER BY x.id DESC LIMIT 1) a ON true WHERE ($1::text='' OR a.status=$1)) SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r."approvalId"::bigint DESC) FROM (SELECT m.id::text AS id,m.code,m."countStatus",m.version,m.counted_at AS "countedAt",m."approvalId"::text AS "approvalId",m.status FROM matches m ORDER BY m."approvalId" DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS counts FROM matches`,[status,(page-1)*20])).rows[0],page,pageSize:20}));}
 async ownerDetail(actor:string,id:string){return this.ownerRead(actor,async c=>{
  const count=await this.load(c,id),r=await this.countRequest(c,id),issues:string[]=[];let original:Awaited<ReturnType<StockCountsService['submittedProof']>>|null=null;
  try{original=await this.submittedProof(c,count,r)}catch(error){if(!(error instanceof ConflictException))throw error;issues.push('ORIGINAL_PROOF_INVALID')}
  let sourceCurrent:boolean|null=null;
  if(original&&r.status==='SUBMITTED'){try{sourceCurrent=fingerprint(await this.inventory.capture(c,original.snapshot.stocks.map(s=>s.productId)))===fingerprint(original.snapshot.stocks)}catch(error){if(!(error instanceof ConflictException))throw error;sourceCurrent=false}if(!sourceCurrent)issues.push('SOURCE_CHANGED');}
  const expired=Boolean(r.expiresAt&&(await c.query('SELECT $1::timestamptz<=clock_timestamp() AS past',[r.expiresAt])).rows[0].past);if(expired&&r.status==='SUBMITTED')issues.push('EXPIRED');
  const independent=actor!==r.requestedBy&&actor!==count.createdBy,pending=Boolean(original&&r.status==='SUBMITTED');
  let application:Record<string,unknown>|null=null;
  if(original&&['SUBMITTED','APPROVED'].includes(count.status)){try{const current=await this.inventory.capture(c,original.snapshot.stocks.map(s=>s.productId));if(fingerprint(current)!==fingerprint(original.snapshot.stocks))throw new ConflictException();const preview=await this.adjustments.prepare(c,original);application={issues:preview.issues,canApproveAndApply:pending&&independent&&!expired&&!preview.issues.length,canApply:count.status==='APPROVED'&&!preview.issues.length,preview:preview.plans.map(p=>({productId:p.productId,delta:p.delta,oldAverageCost:p.stock.average_unit_cost,surplusCost:p.surplusCost,lost:p.lost.map(u=>u.id),recovered:p.recovered.map(u=>u.id)}))}}catch(error){if(!(error instanceof ConflictException))throw error;application={issues:[{code:'SOURCE_CHANGED',message:'Snapshot tồn/serial đã thay đổi; cần kiểm kê lại.'}],canApproveAndApply:false,canApply:false}}}
  if(original&&count.status==='APPLIED')application={applied:this.applicationResult(await this.applicationProof(c,count,r,original)),issues:[],canApproveAndApply:false,canApply:false};
  return {id:count.id,code:count.code,status:count.status,version:count.version,countedAt:count.countedAt,createdBy:count.createdBy,approvedBy:count.approvedBy,approval:{id:r.id,status:r.status,version:r.version,requestedBy:r.requestedBy,approverId:r.approverId,reason:r.reason,decidedAt:r.decidedAt,authority:'OWNER'},originalProofValid:Boolean(original),sourceCurrent,issues,canApprove:pending&&independent&&sourceCurrent===true&&!expired,canReject:pending&&independent,package:original?{snapshot:original.snapshot,items:original.items,...(original.surplusCosts?{surplusCosts:original.surplusCosts}:{})}:null,application};
 });}
 async apply(actor:string,id:string,input:ApplyCountDto,key:string,approve=false){
  const reason=this.reason(input.reason),payload={action:approve?'APPROVE_AND_APPLY':'APPLY',id,...input,reason,...(approve?{decision:'APPROVED'}:{})};
  return this.operation(actor,key,payload,async c=>{
   const before=await this.load(c,id,true),r=await this.countRequest(c,id,true);
   if(before.status==='APPLIED'){
    const pack=await this.submittedProof(c,before,r),applied=await this.applicationProof(c,before,r,pack);
    if(input.expectedRequestVersion!==r.version||input.expectedVersion!==(approve?r.version:applied.approvedVersion))throw new ConflictException('Phiên bản thử lại không khớp bằng chứng áp dụng.');
    // A new-key atomic retry must not become a conflicting latest decision audit.
    if(approve&&(actor!==r.approverId||reason!==r.reason))throw new ConflictException('Phiếu đã áp dụng; chỉ thử lại đúng người duyệt và lý do quyết định gốc.');
    return this.applicationResult(applied);
   }
   if(before.version!==input.expectedVersion||r.version!==input.expectedRequestVersion||before.status!==(approve?'SUBMITTED':'APPROVED')||r.status!==(approve?'SUBMITTED':'APPROVED'))throw new ConflictException('Phiếu hoặc yêu cầu không còn đúng phiên bản/trạng thái.');
   if(approve&&(actor===before.createdBy||actor===r.requestedBy))throw new ForbiddenException('Không được tự duyệt và áp dụng phiếu của mình.');
   const pack=await this.submittedProof(c,before,r);
   if(approve&&r.expiresAt&&(await c.query('SELECT $1::timestamptz<=clock_timestamp() AS past',[r.expiresAt])).rows[0].past)throw new ConflictException('Yêu cầu đã hết hạn.');
   const prepared=await this.adjustments.prepare(c,pack,true);await this.validateSource(c,pack.snapshot.stocks);this.adjustments.assertReady(prepared.issues);
   const decidedAt=approve?await this.approvals.finalize(c,r.id,actor,r.version,'APPROVED',reason):r.decidedAt,approvedBy=approve?actor:r.approverId;
   const changes=await this.adjustments.post(c,id,actor,prepared.plans,before.items);
   await c.query("UPDATE stock_counts SET status='APPLIED',approved_by=$2,version=$3 WHERE id=$1",[id,approvedBy,r.version+2]);
   const result={id,status:'APPLIED',version:r.version+2,approvedVersion:r.version+1,approvalId:r.id,approvedBy,appliedBy:actor,decidedAt,packageFingerprint:fingerprint(pack),...changes};
   await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json) VALUES ($1,'STOCK_COUNT_APPLIED','stock_counts',$2,$3::jsonb,$4::jsonb)",[actor,id,JSON.stringify(before),JSON.stringify(result)]);return this.applicationResult(result);
  },'OWNER');
 }
 async recoveryQc(actor:string,id:string,input:CountRecoveryQcDto,key:string){
  this.ids([input.unitId]);const reason=this.reason(input.reason),proofUrl=this.url(input.proofUrl);
  return this.operation(actor,key,{action:'RECOVERY_QC',id,...input,reason,proofUrl},async c=>{const count=await this.load(c,id,true),r=await this.countRequest(c,id,true);if(count.status!=='APPLIED')throw new ConflictException('Phiếu chưa được áp dụng tìm lại.');const pack=await this.submittedProof(c,count,r),applied=await this.applicationProof(c,count,r,pack);if(!applied.unitChanges.some((u:{id:string;from:string;to:string})=>u.id===input.unitId&&u.from==='LOST'&&u.to==='QC_PENDING'))throw new ConflictException('Serial không thuộc hồ sơ tìm lại này.');const result=await this.adjustments.recoveryQc(c,id,input.unitId,input.expectedInventoryVersion,input.quality==='ACCEPTED');return {id,quality:input.quality,...result};},'WAREHOUSE_STAFF');
 }
 async decide(actor:string,id:string,input:CountDecisionDto,key:string){
  const reason=input.reason.trim();if(reason.length<5||/[\x00-\x1f\x7f]/.test(reason))throw new BadRequestException('Cần lý do quyết định hợp lệ.');
  return this.operation(actor,key,{action:'DECISION',id,...input,reason},async c=>{
   const before=await this.load(c,id,true),r=await this.countRequest(c,id,true);
   if(before.status!=='SUBMITTED'||r.status!=='SUBMITTED'||before.version!==input.expectedVersion||r.version!==input.expectedRequestVersion)throw new ConflictException('Phiếu hoặc yêu cầu duyệt đã thay đổi.');
   if(actor===before.createdBy||actor===r.requestedBy)throw new ForbiddenException('Không được tự duyệt hoặc từ chối phiếu của mình.');
   const original=await this.submittedProof(c,before,r);
   if(input.decision==='APPROVED'){if(r.expiresAt&&(await c.query('SELECT $1::timestamptz<=clock_timestamp() AS past',[r.expiresAt])).rows[0].past)throw new ConflictException('Yêu cầu duyệt đã hết hạn.');await this.validateSource(c,original.snapshot.stocks);}
   const decidedAt=await this.approvals.finalize(c,r.id,actor,r.version,input.decision,reason);
   await c.query('UPDATE stock_counts SET status=$2,approved_by=$3,version=version+1 WHERE id=$1',[id,input.decision,input.decision==='APPROVED'?actor:null]);
   return {id,status:input.decision,version:before.version+1,approvalId:r.id,approvedBy:input.decision==='APPROVED'?actor:null,decidedAt,before};
  },'OWNER');
 }
 async submit(actor:string,id:string,input:SubmitCountDto,key:string){
  const reason=input.reason.trim();if(reason.length<5||/[\x00-\x1f\x7f]/.test(reason))throw new BadRequestException('Cần lý do trình kiểm kê hợp lệ.');
  return this.operation(actor,key,{action:'SUBMIT',id,...input,reason},async c=>{
   const before=await this.load(c,id,true);if(before.createdBy!==actor)throw new ForbiddenException('Chỉ người lập được trình phiếu kiểm kê của mình.');
   if(before.status!=='DRAFT'||before.version!==input.expectedVersion)throw new ConflictException('Phiếu đã đổi trạng thái hoặc phiên bản.');
   const original=(await c.query("SELECT after_json->'result' AS result FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND user_id=$1 AND entity_id=$2 AND after_json->'payload'->>'action'='CREATE' ORDER BY id DESC LIMIT 1",[actor,id])).rows[0]?.result;
   if(!original||original.version!==before.version)throw new ConflictException('Phiếu thiếu bằng chứng lập gốc.');
   const snapshot=await this.originalSnapshot(c,actor,original.snapshot.snapshotId);if(fingerprint(snapshot)!==fingerprint(original.snapshot))throw new ConflictException('Snapshot không khớp bằng chứng gốc.');
   await this.validateSource(c,snapshot.stocks);
   const expected=this.expectedRows(snapshot.stocks,original.items);
   const actual=before.items.map(({productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}:Record<string,unknown>)=>({productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}));
   if(fingerprint(expected)!==fingerprint(actual))throw new ConflictException('Dòng kiểm kê không khớp bằng chứng lập gốc.');
   if(before.approval)throw new ConflictException('Phiếu đã có yêu cầu duyệt cần đối soát.');
   const pack=await this.submissionPackage(c,id,actor,{snapshot,items:original.items});
   for(const l of pack.items){if(l.actualReservedQty!==undefined&&l.surplusEvidence?.costSource==='ACCOUNTANT'&&!pack.surplusCosts?.some(p=>p.productId===l.productId))throw new BusinessException(ErrorCode.COUNT_COST_REQUIRED);}
   const approvalId=await this.approvals.create(c,id,actor,before.version+1,reason,pack);
   await c.query("UPDATE stock_counts SET status='SUBMITTED',version=version+1 WHERE id=$1",[id]);
   return {id,status:'SUBMITTED',version:before.version+1,approvalId,authority:'OWNER',before};
  });
 }
}
