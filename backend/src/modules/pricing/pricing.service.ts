import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {PoolClient} from 'pg';
import {DatabaseService} from '../../database/database.service';
import {TransactionService} from '../../database/transaction.service';
import {ProductDraftsService} from '../products/product-drafts.service';
import {ProductApprovalRequestsService} from '../approvals/product-approval-requests.service';
import {WarrantyPoliciesService} from '../warranties/warranty-policies.service';
import {PricingDecisionDto} from './pricing.dto';

@Injectable()
export class PricingService {
 private cursor="0";
 constructor(private readonly db:DatabaseService,private readonly tx:TransactionService,private readonly products:ProductDraftsService,private readonly approvals:ProductApprovalRequestsService,private readonly policies:WarrantyPoliciesService){}
 private async employee(c:PoolClient,actor:string){if(!(await c.query("SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' FOR SHARE",[actor])).rowCount)throw new ForbiddenException('Nhân viên không còn hoạt động.');}
 private async request(c:PoolClient,id:string,lock=false){const r=(await c.query(`SELECT id::text AS id,approval_type AS "approvalType",ref_id::text AS "productId",requested_by::text AS "requestedBy",approver_id::text AS "approverId",status,requested_amount::text AS amount,requested_version AS version,request_payload AS payload,reason,decided_at AS "decidedAt",expires_at AS "expiresAt" FROM approval_requests WHERE id=$1 AND approval_type IN ('PRODUCT_ACTIVATION','PRODUCT_PRICE_CHANGE','PRODUCT_WARRANTY_CHANGE') AND ref_type='products' ${lock?'FOR UPDATE':''}`,[id])).rows[0];if(!r)throw new NotFoundException('Không tìm thấy đề xuất kích hoạt SKU.');return r;}
 private async read<T>(actor:string,work:(c:PoolClient)=>Promise<T>){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');if(!(await c.query("SELECT 1 FROM employees WHERE user_id=$1 AND status='ACTIVE'",[actor])).rowCount)throw new ForbiddenException();return work(c)});}
 async list(actor:string,status:string,page:number){return this.read(actor,async c=>({page,pageSize:20,...(await c.query(`WITH matches AS (SELECT a.id,a.approval_type,a.status,a.requested_amount,p.sku,p.name,a.ref_id FROM approval_requests a JOIN products p ON p.id=a.ref_id WHERE a.approval_type IN ('PRODUCT_ACTIVATION','PRODUCT_PRICE_CHANGE','PRODUCT_WARRANTY_CHANGE') AND a.ref_type='products' AND ($1::text='' OR a.status=$1)) SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (SELECT id::text AS id,approval_type AS "approvalType",status,requested_amount::text AS amount,sku,name,ref_id::text AS "productId" FROM matches ORDER BY id DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS requests FROM matches`,[status,(page-1)*20])).rows[0]}));}
 async detail(actor:string,id:string){return this.read(actor,async c=>{
  const request=await this.request(c,id);await this.submissionProof(c,request);const product=(await c.query('SELECT p.status,p.version,p.list_price::text AS "listPrice",p.warranty_policy_version AS "warrantyPolicyVersion",b.name AS "brandName",b.status AS "brandStatus" FROM products p LEFT JOIN brands b ON b.id=p.brand_id WHERE p.id=$1',[request.productId])).rows[0];
  if(!product)throw new ConflictException('Missing source SKU.');
  const history=(await c.query('SELECT id::text AS id,old_price::text AS "oldPrice",new_price::text AS "newPrice",effective_at AS "effectiveAt",applied_at AS "appliedAt",effective_at<=clock_timestamp() AS due FROM product_price_history WHERE approval_id=$1 AND product_id=$2 ORDER BY id',[id,request.productId])).rows;
  const policySchedule=request.approvalType==='PRODUCT_WARRANTY_CHANGE'&&request.status==='APPROVED'?await this.policySchedule(c,request):null;
  return {...request,product,history,...(request.approvalType==='PRODUCT_WARRANTY_CHANGE'?{policySchedule}:{}),canDecide:request.status==='SUBMITTED'&&request.requestedBy!==actor&&product?.status===(request.approvalType==='PRODUCT_ACTIVATION'?'PENDING_APPROVAL':'ACTIVE')&&product.version===request.version};
 });}
 private async operation(actor:string,key:string,payload:unknown,work:(c:PoolClient)=>Promise<Record<string,unknown>>){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
  const operationKey=`UC55:${key.toLowerCase()}`,fingerprint=createHash('sha256').update(JSON.stringify({actor,payload})).digest('hex');
  try{return await this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);await this.employee(c,actor);
   const old=(await c.query("SELECT after_json FROM audit_logs WHERE action='PRICING_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1",[operationKey])).rows[0];if(old){if(old.after_json.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');return old.after_json.result;}
   const result=await work(c);await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES ($1,'PRICING_OPERATION','products',$2,$3::jsonb)",[actor,result.productId,JSON.stringify({operationKey,fingerprint,payload,result})]);return result;
  });}catch(e){if((e as {code?:string}).code==='23505')throw new ConflictException('SKU đã có lịch giá chưa áp dụng.');throw e;}
 }
 private async submissionProof(c:PoolClient,r:Awaited<ReturnType<PricingService['request']>>){
  const p=r.payload,pack=p?.package,priceOnly=r.approvalType==='PRODUCT_PRICE_CHANGE',warrantyOnly=r.approvalType==='PRODUCT_WARRANTY_CHANGE',active=priceOnly||warrantyOnly;
  if(p?.approvalUseCase!=='UC55'||p.authority!=='OWNER'||p.version!==r.version||!pack?.technical||pack.technical.id!==r.productId||pack.technical.version!==r.version-1||pack.technical.status!==(active?'ACTIVE':'DRAFT')||pack.proposedPrice!==r.amount||(active?pack.mode!==(priceOnly?'PRICE_ONLY':'WARRANTY_ONLY'):pack.imagesMatchSku!==true||pack.imageAttestationBy!==r.requestedBy))throw new ConflictException('Invalid original proposal package.');
  if(pack.warrantyPolicySource!==undefined&&(pack.warrantyPolicySource!=='PROPOSED'||priceOnly))throw new ConflictException('Invalid policy source.');
  const action=priceOnly?'SUBMIT_PRICE_CHANGE':warrantyOnly?'SUBMIT_WARRANTY_CHANGE':'SUBMIT_ACTIVATION';
  const submission=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='PRODUCT_DRAFT_OPERATION' AND entity_id=$1 AND after_json->'result'->'approval'->>'id'=$2 AND after_json->'payload'->>'action'=$3 ORDER BY id DESC LIMIT 1",[r.productId,r.id,action])).rows[0];
  let policyMatches=false;
  if(priceOnly)policyMatches=pack.technical.warrantyPolicyVersion===null?pack.warrantyPolicy===null:pack.technical.warrantyPolicyVersion===pack.warrantyPolicy?.versionCode;
  else if(pack.warrantyPolicySource==='PROPOSED')policyMatches=!!submission?.after_json.payload.newWarrantyPolicy&&submission.after_json.payload.warrantyPolicyVersion===undefined&&isDeepStrictEqual(this.policies.freeze(submission.after_json.payload.newWarrantyPolicy,pack.effectiveAt),pack.warrantyPolicy);
  else policyMatches=!submission?.after_json.payload.newWarrantyPolicy&&submission?.after_json.payload.warrantyPolicyVersion===pack.warrantyPolicy?.versionCode;
  const priceMatches=warrantyOnly?pack.proposedPrice===pack.technical.listPrice:submission?.after_json.payload.proposedPrice===pack.proposedPrice;
  if(!submission||submission.actor!==r.requestedBy||!isDeepStrictEqual(submission.after_json.result.before,pack.technical)||!priceMatches||submission.after_json.payload.effectiveAt!==pack.effectiveAt||!policyMatches)throw new ConflictException('Missing original submission proof or modified package.');
  return pack;
 }
 private async validate(c:PoolClient,r:Awaited<ReturnType<PricingService['request']>>,expectedVersion:number,checkReferences=true){
  const pack=await this.submissionProof(c,r);
  const product=await this.products.validateFrozen(c,r.productId,pack.technical,checkReferences);
  if(product.status!==(r.approvalType==='PRODUCT_ACTIVATION'?'PENDING_APPROVAL':'ACTIVE')||product.version!==expectedVersion)throw new ConflictException('Trạng thái hoặc phiên bản SKU đã thay đổi.');
  if(r.approvalType==='PRODUCT_PRICE_CHANGE'&&pack.warrantyPolicy===null&&product.warrantyPolicyVersion===null)return {product,pack};
  if(pack.warrantyPolicySource==='PROPOSED'&&r.status==='SUBMITTED')return {product,pack};
  if(pack.warrantyPolicySource==='PROPOSED'&&!(await c.query("SELECT 1 FROM warranty_policies WHERE version_code=$1 AND approved_by=$2",[pack.warrantyPolicy.versionCode,r.approverId])).rowCount)throw new ConflictException('Phiên bản mới thiếu Chủ cửa hàng phê duyệt gốc.');
  if(pack.warrantyPolicySource==='PROPOSED'){
   const publication=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='WARRANTY_POLICY_PUBLISHED' AND after_json->>'approvalId'=$1 ORDER BY id DESC LIMIT 1",[r.id])).rows[0];
   if(!publication||publication.actor!==r.approverId||!isDeepStrictEqual(publication.after_json.policy,pack.warrantyPolicy))throw new ConflictException('Thiếu bằng chứng công bố phiên bản bảo hành.');
  }
  const policy=(await c.query(`SELECT version_code AS "versionCode",vehicle_months AS "vehicleMonths",battery_months AS "batteryMonths",motor_months AS "motorMonths",terms,maintenance_schedule AS "maintenanceSchedule",effective_at AS "effectiveAt" FROM warranty_policies WHERE version_code=$1 AND effective_at<=$2 FOR SHARE`,[pack.warrantyPolicy.versionCode,pack.effectiveAt])).rows[0];
  if(!policy||!isDeepStrictEqual(JSON.parse(JSON.stringify(policy)),pack.warrantyPolicy))throw new ConflictException('Chính sách bảo hành đã khác gói được trình.');return {product,pack};
 }
 async decide(actor:string,id:string,input:PricingDecisionDto,key:string){const reason=input.reason.trim();if(reason.length<5||/[\x00-\x1f\x7f]/.test(reason))throw new BadRequestException('Cần lý do hợp lệ.');
  return this.operation(actor,key,{action:'DECIDE',id,...input,reason},async c=>{
   const hint=await this.request(c,id);await this.products.lockedSnapshot(c,hint.productId);const r=await this.request(c,id,true);
   if(r.status!=='SUBMITTED'||r.version!==input.expectedVersion)throw new ConflictException('Đề xuất đã được xử lý hoặc sai phiên bản.');if(r.requestedBy===actor)throw new ForbiddenException('Không được tự duyệt đề xuất.');
   if(r.expiresAt&&new Date(r.expiresAt).getTime()<=Date.now())throw new ConflictException('Đề xuất đã hết hạn.');
   const {product,pack}=await this.validate(c,r,r.version,input.decision==='APPROVED');let historyId:string|null=null;
   if(input.decision==='APPROVED'){
    if(r.approvalType==='PRODUCT_ACTIVATION'&&!input.imagesReviewed)throw new BadRequestException('Cần kiểm tra ảnh thực tế trước khi duyệt.');
    if(!(await c.query('SELECT 1 WHERE $1::timestamptz>clock_timestamp()',[pack.effectiveAt])).rowCount)throw new ConflictException('Thời điểm đề xuất đã qua; cần trình lại.');
    if(pack.warrantyPolicySource==='PROPOSED')await this.policies.publish(c,pack.warrantyPolicy,actor,id);
    if(r.approvalType!=='PRODUCT_WARRANTY_CHANGE')historyId=(await c.query(`INSERT INTO product_price_history(product_id,old_price,new_price,effective_at,changed_by,approval_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id::text AS id`,[r.productId,product.listPrice,pack.proposedPrice,pack.effectiveAt,actor,id])).rows[0].id;
   }
   await this.approvals.finalize(c,id,actor,input.decision,reason);if(r.approvalType!=='PRODUCT_ACTIVATION')await this.products.priceVersion(c,r.productId);else await this.products.approvalTransition(c,r.productId,input.decision==='REJECTED');
   return {approvalId:id,productId:r.productId,status:input.decision,productVersion:product.version+1,historyId,...(r.approvalType==='PRODUCT_WARRANTY_CHANGE'?{warrantyPolicyVersion:pack.warrantyPolicy.versionCode}:{}),oldPrice:product.listPrice,newPrice:pack.proposedPrice,effectiveAt:pack.effectiveAt};
  });
 }
 private async policySchedule(c:PoolClient,r:Awaited<ReturnType<PricingService['request']>>){
  const applied=(await c.query("SELECT after_json FROM audit_logs WHERE action='PRODUCT_WARRANTY_CHANGE_APPLIED' AND after_json->>'approvalId'=$1 ORDER BY id DESC LIMIT 1",[r.id])).rows[0]?.after_json;
  const due=(await c.query('SELECT $1::timestamptz<=clock_timestamp() AS due',[r.payload.package.effectiveAt])).rows[0].due;
  return {effectiveAt:r.payload.package.effectiveAt,due,appliedAt:applied?.appliedAt??null};
 }
 private async applyWarrantyRequest(c:PoolClient,r:Awaited<ReturnType<PricingService['request']>>,expectedVersion?:number,actor:string|null=null){
  const pack=await this.submissionProof(c,r);
  const decision=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='PRICING_OPERATION' AND after_json->'payload'->>'action'='DECIDE' AND after_json->'result'->>'approvalId'=$1 ORDER BY id DESC LIMIT 1",[r.id])).rows[0],result=decision?.after_json.result;
  if(r.status!=='APPROVED'||!r.approverId||!r.decidedAt||r.requestedBy===r.approverId||!result||result.status!=='APPROVED'||result.historyId!==null||decision.actor!==r.approverId||result.warrantyPolicyVersion!==pack.warrantyPolicy.versionCode||result.oldPrice!==pack.technical.listPrice||result.newPrice!==pack.technical.listPrice||result.effectiveAt!==pack.effectiveAt||result.productVersion!==r.version+1)throw new ConflictException('Thiếu quyết định bảo hành hợp lệ.');
  if(expectedVersion!==undefined&&expectedVersion!==result.productVersion)throw new ConflictException('Phiên bản áp dụng đã thay đổi.');
  const old=(await c.query("SELECT after_json FROM audit_logs WHERE action='PRODUCT_WARRANTY_CHANGE_APPLIED' AND after_json->>'approvalId'=$1 ORDER BY id DESC LIMIT 1",[r.id])).rows[0];
  if(old){const a=old.after_json;if(a.productId!==r.productId||a.warrantyPolicyVersion!==pack.warrantyPolicy.versionCode||a.oldPrice!==result.oldPrice||a.newPrice!==result.newPrice||a.effectiveAt!==pack.effectiveAt||a.productVersion!==result.productVersion+1||!a.appliedAt)throw new ConflictException('Bằng chứng áp dụng bảo hành không khớp quyết định.');return a;}
  if(!(await this.policySchedule(c,r)).due)throw new ConflictException('Chưa đến thời điểm hiệu lực.');
  const {product}=await this.validate(c,r,result.productVersion);
  if((await c.query('SELECT 1 FROM product_price_history WHERE product_id=$1 AND applied_at IS NULL',[r.productId])).rowCount)throw new ConflictException('SKU có lịch giá chưa áp dụng; cần đối soát.');
  await this.products.applyWarranty(c,r.productId,pack.warrantyPolicy);
  const appliedAt=(await c.query('SELECT clock_timestamp() AS now')).rows[0].now.toISOString();
  const applied={productId:r.productId,approvalId:r.id,status:'ACTIVE',productVersion:product.version+1,oldPrice:product.listPrice,newPrice:product.listPrice,oldWarrantyPolicyVersion:product.warrantyPolicyVersion,warrantyPolicyVersion:pack.warrantyPolicy.versionCode,effectiveAt:pack.effectiveAt,appliedAt};
  await c.query("INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES ($1,'PRODUCT_WARRANTY_CHANGE_APPLIED','products',$2,$3::jsonb)",[actor,r.productId,JSON.stringify(applied)]);
  return applied;
 }
 private async activate(c:PoolClient,id:string,expectedVersion?:number,actor:string|null=null){
  const hint=await this.request(c,id);await this.products.lockedSnapshot(c,hint.productId);const r=await this.request(c,id,true);
  if(r.approvalType==='PRODUCT_WARRANTY_CHANGE')return this.applyWarrantyRequest(c,r,expectedVersion,actor);
  const histories=(await c.query('SELECT id::text AS id,old_price::text AS "oldPrice",new_price::text AS "newPrice",effective_at AS "effectiveAt",applied_at AS "appliedAt",changed_by::text AS "changedBy",effective_at<=clock_timestamp() AS due FROM product_price_history WHERE approval_id=$1 AND product_id=$2 ORDER BY id FOR UPDATE',[id,r.productId])).rows;
  const decision=(await c.query("SELECT user_id::text AS actor,after_json FROM audit_logs WHERE action='PRICING_OPERATION' AND after_json->'payload'->>'action'='DECIDE' AND after_json->'result'->>'approvalId'=$1 ORDER BY id DESC LIMIT 1",[id])).rows[0],h=histories[0],result=decision?.after_json.result;
  if(r.status!=='APPROVED'||!r.approverId||!r.decidedAt||histories.length!==1||!result||result.status!=='APPROVED'||result.historyId!==h.id||decision.actor!==r.approverId||h.changedBy!==r.approverId||result.oldPrice!==h.oldPrice||result.newPrice!==h.newPrice||result.effectiveAt!==h.effectiveAt.toISOString()||r.requestedBy===r.approverId)throw new ConflictException('Thiếu quyết định/lịch giá hợp lệ.');
  if(expectedVersion!==undefined&&expectedVersion!==result.productVersion)throw new ConflictException('Phiên bản áp dụng đã thay đổi.');
  const appliedAction=r.approvalType==='PRODUCT_PRICE_CHANGE'?'PRODUCT_PRICE_CHANGE_APPLIED':'PRODUCT_ACTIVATION_APPLIED';
  if(h.appliedAt){const applied=(await c.query("SELECT after_json FROM audit_logs WHERE action=$2 AND after_json->>'historyId'=$1",[h.id,appliedAction])).rows[0];if(!applied)throw new ConflictException('Lịch đã áp dụng nhưng thiếu audit.');return applied.after_json;}
  if(!h.due)throw new ConflictException('Chưa đến thời điểm hiệu lực.');
  const {product,pack}=await this.validate(c,r,result.productVersion);
  if(h.oldPrice!==product.listPrice||h.newPrice!==pack.proposedPrice)throw new ConflictException('Giá nguồn/lịch không khớp.');
  if(r.approvalType==='PRODUCT_PRICE_CHANGE')await this.products.applyPrice(c,r.productId,h.newPrice);else await this.products.activate(c,r.productId,h.newPrice,pack.warrantyPolicy);
  await c.query('UPDATE product_price_history SET applied_at=clock_timestamp() WHERE id=$1',[h.id]);
  const applied={productId:r.productId,approvalId:id,historyId:h.id,status:'ACTIVE',productVersion:product.version+1,oldPrice:h.oldPrice,newPrice:h.newPrice,effectiveAt:pack.effectiveAt};
  await c.query(r.approvalType==='PRODUCT_PRICE_CHANGE'?"INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES ($1,'PRODUCT_PRICE_CHANGE_APPLIED','products',$2,$3::jsonb)":"INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES ($1,'PRODUCT_ACTIVATION_APPLIED','products',$2,$3::jsonb)",[actor,r.productId,JSON.stringify(applied)]);return applied;
 }
 async apply(actor:string,id:string,version:number,key:string){return this.operation(actor,key,{action:'APPLY_DUE',id,expectedVersion:version},c=>this.activate(c,id,version,actor));}
 async scanDue(){const rows=await this.db.query<{id:string}>(`SELECT a.id::text AS id FROM approval_requests a LEFT JOIN product_price_history h ON h.approval_id=a.id AND h.product_id=a.ref_id WHERE a.approval_type IN ('PRODUCT_ACTIVATION','PRODUCT_PRICE_CHANGE','PRODUCT_WARRANTY_CHANGE') AND a.ref_type='products' AND a.id>$1 AND a.status='APPROVED' AND ((a.approval_type<>'PRODUCT_WARRANTY_CHANGE' AND h.applied_at IS NULL AND h.effective_at<=clock_timestamp()) OR (a.approval_type='PRODUCT_WARRANTY_CHANGE' AND a.request_payload->'package'->>'effectiveAt'<=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AND NOT EXISTS(SELECT 1 FROM audit_logs l WHERE l.action='PRODUCT_WARRANTY_CHANGE_APPLIED' AND l.after_json->>'approvalId'=a.id::text))) ORDER BY a.id LIMIT 20`,[this.cursor]);let applied=0,failed=0;for(const r of rows.rows){try{await this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await c.query("SET LOCAL lock_timeout='3s'");await this.activate(c,r.id)});applied++;}catch{failed++;}}const more=rows.rows.length===20;this.cursor=more?rows.rows[rows.rows.length-1].id:'0';return {scanned:rows.rows.length,applied,failed,more};}
}
