import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {createHash,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {InventoryCountSnapshotService,type CountStock} from '../inventory/inventory-count-snapshot.service';
import {StockCountApprovalRequestsService} from '../approvals/stock-count-approval-requests.service';
import {CountDecisionDto,CountLineDto,CountSnapshotDto,CreateCountDto,SubmitCountDto} from './stock-counts.dto';
function canonical(v:unknown):unknown {if(Array.isArray(v))return v.map(canonical);if(v!==null&&typeof v==='object')return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,value])=>[k,canonical(value)]));return v;}
const fingerprint=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
@Injectable()
export class StockCountsService {
 constructor(private readonly tx:TransactionService,private readonly inventory:InventoryCountSnapshotService,private readonly approvals:StockCountApprovalRequestsService){}
 private async employee(c:PoolClient,actor:string,lock=false){if(!(await c.query(`SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' ${lock?'FOR SHARE':''}`,[actor])).rowCount)throw new ForbiddenException('Nhân viên không còn hoạt động.');}
 private read<T>(actor:string,work:(c:PoolClient)=>Promise<T>){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.employee(c,actor);return work(c)});}
 private ids(ids:string[]){if(new Set(ids).size!==ids.length||ids.some(id=>BigInt(id)>9223372036854775807n))throw new BadRequestException('SKU trùng hoặc ID không hợp lệ.');return [...ids].sort((a,b)=>BigInt(a)<BigInt(b)?-1:1);}
 private async owner(c:PoolClient,actor:string,lock=false){if(!(await c.query(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id JOIN employees e ON e.user_id=u.id WHERE u.id=$1 AND u.status='ACTIVE' AND r.code='OWNER' AND e.status='ACTIVE' ${lock?'FOR SHARE OF u,r,e':''}`,[actor])).rowCount)throw new ForbiddenException('Chỉ Chủ cửa hàng đang hoạt động được duyệt kiểm kê.');}
 private ownerRead<T>(actor:string,work:(c:PoolClient)=>Promise<T>){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.owner(c,actor);return work(c)});}
 async ownerAccess(actor:string){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');try{await this.owner(c,actor);return {canDecide:true}}catch(error){if(error instanceof ForbiddenException)return {canDecide:false};throw error}});}
 private operation(actor:string,key:string,payload:unknown,work:(c:PoolClient)=>Promise<Record<string,unknown>>,owner=false){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
  const operationKey='UC30:'+key.toLowerCase(),hash=fingerprint({actor,payload});
  return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);if(owner)await this.owner(c,actor,true);else await this.employee(c,actor,true);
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
 async create(actor:string,input:CreateCountDto,key:string){
  this.ids(input.items.map(i=>i.productId));
  return this.operation(actor,key,{action:'CREATE',...input},async c=>{
   const snapshot=await this.originalSnapshot(c,actor,input.snapshotId);await this.validateSource(c,snapshot.stocks);
   if(snapshot.stocks.length!==input.items.length)throw new BadRequestException('Số đếm phải đủ các SKU trong snapshot.');
   const lines=snapshot.stocks.map(s=>{const line=input.items.find(i=>i.productId===s.productId);if(!line||line.expectedInventoryVersion!==s.inventoryVersion)throw new ConflictException('Phiên bản kiểm kê không khớp snapshot.');
    const reason=line.reason.trim(),frames=line.frameNumbers.map(f=>f.trim());if(/[\x00-\x1f\x7f]/.test(reason+frames.join(''))||frames.some(f=>!f)||new Set(frames).size!==frames.length)throw new BadRequestException('Lý do hoặc danh sách số khung không hợp lệ.');
    if(line.countedQty!==s.systemQty&&reason.length<5)throw new BadRequestException('Chênh lệch phải có lý do ít nhất 5 ký tự.');
    if(s.kind==='ACCESSORY'&&frames.length||s.kind==='VEHICLE'&&(frames.length!==line.countedQty||frames.some(f=>!s.units.some(u=>u.frameNumber===f))))throw new BadRequestException('Số đếm và số khung phải khớp đúng SKU trong snapshot.');
    return {...line,reason,frameNumbers:frames};});
   const count=(await c.query(`INSERT INTO stock_counts(code,status,counted_at,created_by) VALUES ($1,'DRAFT',$2,$3) RETURNING id::text AS id,code,status,version`,['SC-'+randomUUID(),snapshot.capturedAt,actor])).rows[0];
   for(const s of snapshot.stocks){const line=lines.find(l=>l.productId===s.productId)!;
    await c.query('INSERT INTO stock_count_items(stock_count_id,product_id,system_qty,counted_qty,discrepancy_reason,inventory_version) VALUES ($1,$2,$3,$4,$5,$6)',[count.id,s.productId,s.systemQty,line.countedQty,line.reason,s.inventoryVersion]);
    for(const u of s.units)await c.query('INSERT INTO stock_count_items(stock_count_id,product_id,vehicle_unit_id,system_qty,counted_qty,discrepancy_reason,inventory_version) VALUES ($1,$2,$3,1,$4,$5,$6)',[count.id,s.productId,u.id,line.frameNumbers.includes(u.frameNumber)?1:0,line.reason,s.inventoryVersion]);
   }
   return {...count,snapshot,items:lines};
  });
 }
 private async load(c:PoolClient,id:string,lock=false){
  const row=(await c.query(`SELECT id::text AS id,code,status,counted_at AS "countedAt",created_by::text AS "createdBy",approved_by::text AS "approvedBy",version FROM stock_counts WHERE id=$1 ${lock?'FOR UPDATE':''}`,[id])).rows[0];if(!row)throw new NotFoundException('Không tìm thấy phiếu kiểm kê.');
  const items=(await c.query(`SELECT l.id::text AS id,l.product_id::text AS "productId",p.sku,p.name,p.product_kind AS kind,l.vehicle_unit_id::text AS "vehicleUnitId",v.frame_number AS "frameNumber",l.system_qty AS "systemQty",l.counted_qty AS "countedQty",l.inventory_version AS "inventoryVersion",l.discrepancy_reason AS reason FROM stock_count_items l JOIN products p ON p.id=l.product_id LEFT JOIN vehicle_units v ON v.id=l.vehicle_unit_id WHERE l.stock_count_id=$1 ORDER BY l.id`,[id])).rows;
  const proof=(await c.query("SELECT after_json->'result' AS result FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND entity_id=$1 AND after_json->'payload'->>'action'='CREATE' ORDER BY id DESC LIMIT 1",[id])).rows[0]?.result;
  for(const item of items){if(item.vehicleUnitId){const frozen=proof?.snapshot?.stocks?.find((s:CountStock)=>s.productId===item.productId)?.units?.find((u:CountStock['units'][number])=>u.id===item.vehicleUnitId);item.frameNumber=frozen?.frameNumber??null;}}
  const approval=(await c.query("SELECT a.id::text AS id,a.status,a.requested_version AS version,a.request_payload->>'authority' AS authority,a.reason,a.approver_id::text AS \"approverId\",a.decided_at AS \"decidedAt\" FROM approval_requests a WHERE a.ref_type='stock_counts' AND a.ref_id=$1 AND a.approval_type='STOCK_COUNT' ORDER BY a.id DESC LIMIT 1",[id])).rows[0]??null;
  return {...row,items,approval,proofAvailable:Boolean(proof)};
 }
 async detail(actor:string,id:string){return this.read(actor,c=>this.load(c,id));}
 async list(actor:string,status:string,page:number){return this.read(actor,async c=>({... (await c.query(`WITH matches AS (SELECT id,code,status,counted_at,version FROM stock_counts WHERE $1::text='' OR status=$1)
  SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (SELECT m.id::text AS id,m.code,m.status,m.counted_at AS "countedAt",m.version FROM matches m ORDER BY m.id DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS counts FROM matches`,[status,(page-1)*20])).rows[0],page,pageSize:20}));}
 private async creationProof(c:PoolClient,before:Awaited<ReturnType<StockCountsService['load']>>){
  const record=(await c.query("SELECT after_json->'result' AS result FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND user_id=$1 AND entity_id=$2 AND after_json->'payload'->>'action'='CREATE' ORDER BY id DESC LIMIT 1",[before.createdBy,before.id])).rows[0]?.result;
  if(!record||record.id!==before.id||record.code!==before.code||!record.snapshot?.snapshotId||!Array.isArray(record.items)||!Array.isArray(record.snapshot.stocks))throw new ConflictException('Phiếu thiếu bằng chứng lập gốc.');
  const original=record as {id:string;code:string;version:number;snapshot:{snapshotId:string;capturedAt:string;stocks:CountStock[]};items:CountLineDto[]};
  const snapshot=await this.originalSnapshot(c,before.createdBy,original.snapshot.snapshotId);
  if(fingerprint(snapshot)!==fingerprint(original.snapshot)||new Date(before.countedAt).getTime()!==new Date(snapshot.capturedAt).getTime())throw new ConflictException('Snapshot không khớp bằng chứng gốc.');
  const expected=snapshot.stocks.flatMap(s=>{const l=original.items.find(i=>i.productId===s.productId);if(!l)throw new ConflictException('Thiếu quan sát gốc.');return [{productId:s.productId,vehicleUnitId:null,systemQty:s.systemQty,countedQty:l.countedQty,inventoryVersion:s.inventoryVersion,reason:l.reason},...s.units.map(u=>({productId:s.productId,vehicleUnitId:u.id,systemQty:1,countedQty:l.frameNumbers.includes(u.frameNumber)?1:0,inventoryVersion:s.inventoryVersion,reason:l.reason}))]});
  const actual=before.items.map(({productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}:Record<string,unknown>)=>({productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}));
  if(fingerprint(expected)!==fingerprint(actual))throw new ConflictException('Dòng kiểm kê không khớp bằng chứng lập gốc.');
  return original;
 }
 private async countRequest(c:PoolClient,id:string,lock=false){
  const rows=(await c.query(`SELECT a.id::text AS id,a.status,a.requested_by::text AS "requestedBy",a.approver_id::text AS "approverId",a.requested_version AS version,a.request_payload AS payload,a.requested_amount::text AS amount,a.reason,a.decided_at AS "decidedAt",a.expires_at AS "expiresAt" FROM approval_requests a WHERE a.ref_type='stock_counts' AND a.ref_id=$1 AND a.approval_type='STOCK_COUNT' ORDER BY a.id ${lock?'FOR UPDATE':''}`,[id])).rows;
  if(rows.length!==1)throw new ConflictException('Phiếu phải có đúng một yêu cầu duyệt kiểm kê.');return rows[0];
 }
 private async submittedProof(c:PoolClient,count:Awaited<ReturnType<StockCountsService['load']>>,request:Awaited<ReturnType<StockCountsService['countRequest']>>){
  const original=await this.creationProof(c,count),submitted=(await c.query("SELECT after_json FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND user_id=$1 AND entity_id=$2 AND after_json->'payload'->>'action'='SUBMIT' ORDER BY id DESC LIMIT 1",[count.createdBy,count.id])).rows[0]?.after_json;
  const normalized=(items:Array<Record<string,unknown>>)=>items.map(({id,productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason})=>({id,productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}));
  if(!submitted||request.requestedBy!==count.createdBy||request.amount!==null||request.payload?.authority!=='OWNER'||request.payload?.approvalUseCase!=='UC30'||request.payload?.version!==request.version||
   request.version!==original.version+1||submitted.payload.id!==count.id||submitted.payload.expectedVersion!==original.version||submitted.result?.id!==count.id||submitted.result.approvalId!==request.id||submitted.result.version!==request.version||submitted.result.status!=='SUBMITTED'||
   submitted.result.before?.createdBy!==count.createdBy||submitted.result.before?.code!==count.code||submitted.result.before?.version!==original.version||
   !request.payload?.package||fingerprint(request.payload.package)!==fingerprint({snapshot:original.snapshot,items:original.items})||!Array.isArray(submitted.result.before?.items)||fingerprint(normalized(submitted.result.before.items))!==fingerprint(normalized(count.items)))throw new ConflictException('Yêu cầu không khớp bằng chứng trình duyệt gốc.');
  if(request.status==='SUBMITTED'){if(count.status!=='SUBMITTED'||count.version!==request.version||count.approvedBy!==null||request.approverId!==null||request.decidedAt!==null)throw new ConflictException('Trạng thái trình duyệt không khớp.');}
  else {const decision=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='STOCK_COUNT_OPERATION' AND entity_id=$1 AND after_json->'payload'->>'action'='DECISION' ORDER BY id DESC LIMIT 1",[count.id])).rows[0];if(!decision||!['APPROVED','REJECTED'].includes(request.status)||count.status!==request.status||count.version!==request.version+1||decision.actor!==request.approverId||decision.after_json.payload?.decision!==request.status||decision.after_json.payload.reason!==request.reason||decision.after_json.result.approvalId!==request.id||decision.after_json.result.version!==count.version||count.approvedBy!==(request.status==='APPROVED'?request.approverId:null)||!request.decidedAt)throw new ConflictException('Thiếu bằng chứng quyết định độc lập.');}
  return original;
 }
 async ownerList(actor:string,status:string,page:number){return this.ownerRead(actor,async c=>({... (await c.query(`WITH matches AS (SELECT s.id,s.code,s.status AS "countStatus",s.version,s.counted_at,a.id AS "approvalId",a.status FROM stock_counts s JOIN LATERAL (SELECT x.id,x.status FROM approval_requests x WHERE x.ref_type='stock_counts' AND x.ref_id=s.id AND x.approval_type='STOCK_COUNT' ORDER BY x.id DESC LIMIT 1) a ON true WHERE ($1::text='' OR a.status=$1)) SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r."approvalId"::bigint DESC) FROM (SELECT m.id::text AS id,m.code,m."countStatus",m.version,m.counted_at AS "countedAt",m."approvalId"::text AS "approvalId",m.status FROM matches m ORDER BY m."approvalId" DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS counts FROM matches`,[status,(page-1)*20])).rows[0],page,pageSize:20}));}
 async ownerDetail(actor:string,id:string){return this.ownerRead(actor,async c=>{
  const count=await this.load(c,id),r=await this.countRequest(c,id),issues:string[]=[];let original:Awaited<ReturnType<StockCountsService['submittedProof']>>|null=null;
  try{original=await this.submittedProof(c,count,r)}catch(error){if(!(error instanceof ConflictException))throw error;issues.push('ORIGINAL_PROOF_INVALID')}
  let sourceCurrent:boolean|null=null;
  if(original&&r.status==='SUBMITTED'){try{sourceCurrent=fingerprint(await this.inventory.capture(c,original.snapshot.stocks.map(s=>s.productId)))===fingerprint(original.snapshot.stocks)}catch(error){if(!(error instanceof ConflictException))throw error;sourceCurrent=false}if(!sourceCurrent)issues.push('SOURCE_CHANGED');}
  const expired=Boolean(r.expiresAt&&(await c.query('SELECT $1::timestamptz<=clock_timestamp() AS past',[r.expiresAt])).rows[0].past);if(expired&&r.status==='SUBMITTED')issues.push('EXPIRED');
  const independent=actor!==r.requestedBy&&actor!==count.createdBy,pending=Boolean(original&&r.status==='SUBMITTED');
  return {id:count.id,code:count.code,status:count.status,version:count.version,countedAt:count.countedAt,createdBy:count.createdBy,approvedBy:count.approvedBy,approval:{id:r.id,status:r.status,version:r.version,requestedBy:r.requestedBy,approverId:r.approverId,reason:r.reason,decidedAt:r.decidedAt,authority:'OWNER'},originalProofValid:Boolean(original),sourceCurrent,issues,canApprove:pending&&independent&&sourceCurrent===true&&!expired,canReject:pending&&independent,package:original?{snapshot:original.snapshot,items:original.items}:null};
 });}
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
  },true);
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
   const expected=snapshot.stocks.flatMap(s=>{const l=original.items.find((i:{productId:string})=>i.productId===s.productId);return [{productId:s.productId,vehicleUnitId:null,systemQty:s.systemQty,countedQty:l.countedQty,inventoryVersion:s.inventoryVersion,reason:l.reason},...s.units.map(u=>({productId:s.productId,vehicleUnitId:u.id,systemQty:1,countedQty:l.frameNumbers.includes(u.frameNumber)?1:0,inventoryVersion:s.inventoryVersion,reason:l.reason}))]});
   const actual=before.items.map(({productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}:Record<string,unknown>)=>({productId,vehicleUnitId,systemQty,countedQty,inventoryVersion,reason}));
   if(fingerprint(expected)!==fingerprint(actual))throw new ConflictException('Dòng kiểm kê không khớp bằng chứng lập gốc.');
   if(before.approval)throw new ConflictException('Phiếu đã có yêu cầu duyệt cần đối soát.');
   const approvalId=await this.approvals.create(c,id,actor,before.version+1,reason,{snapshot,items:original.items});
   await c.query("UPDATE stock_counts SET status='SUBMITTED',version=version+1 WHERE id=$1",[id]);
   return {id,status:'SUBMITTED',version:before.version+1,approvalId,authority:'OWNER',before};
  });
 }
}
