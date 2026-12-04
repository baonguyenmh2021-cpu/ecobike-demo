import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';import {createHash} from 'node:crypto';import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';import {purchaseId} from '../procurement/procurement.service';import {SpecificationsService} from '../specifications/specifications.service';import {DraftImageDto,ProductDraftDto,UpdateProductDraftDto,SubmitProductDraftDto,SubmitPriceChangeDto,SubmitWarrantyChangeDto} from './product-drafts.dto';
import {ProductApprovalRequestsService} from '../approvals/product-approval-requests.service';
import {WarrantyPoliciesService} from '../warranties/warranty-policies.service';
import {isDeepStrictEqual} from 'node:util';
@Injectable()
export class ProductDraftsService {
 constructor(private readonly tx:TransactionService,private readonly specs:SpecificationsService,private readonly approvals:ProductApprovalRequestsService,private readonly policyVersions:WarrantyPoliciesService){}
 async lockedSnapshot(c:PoolClient,id:string){if(!(await c.query('SELECT id FROM products WHERE id=$1 FOR UPDATE',[id])).rowCount)throw new NotFoundException('Không tìm thấy SKU.');return this.load(c,id);}
 async validateFrozen(c:PoolClient,id:string,frozen:Record<string,unknown>,checkReferences=true){
  const current=await this.load(c,id);
  const technical=(value:Record<string,unknown>)=>Object.fromEntries(Object.entries(value).filter(([k])=>!['status','version','approval'].includes(k)));
  if(!isDeepStrictEqual(technical(current),technical(frozen)))throw new ConflictException('Dữ liệu SKU đã khác gói được trình; cần đề xuất mới.');
  if(checkReferences)await this.references(c,this.fields(current));return current;
 }
 async approvalTransition(c:PoolClient,id:string,rejected:boolean){await c.query(`UPDATE products SET status=$2,version=version+1 WHERE id=$1`,[id,rejected?'DRAFT':'PENDING_APPROVAL']);}
 async activate(c:PoolClient,id:string,price:string,policy:{versionCode:string;vehicleMonths:number;batteryMonths:number|null;motorMonths:number|null}){
  await c.query(`UPDATE products SET status='ACTIVE',list_price=$2,warranty_months=$3,battery_warranty_months=CASE WHEN EXISTS(SELECT 1 FROM electric_specs WHERE product_id=$1) THEN $4::int ELSE NULL END,warranty_policy_version=$5,version=version+1 WHERE id=$1`,[id,price,policy.vehicleMonths,policy.batteryMonths,policy.versionCode]);
  await this.specs.applyMotorWarranty(c,id,policy.motorMonths);
 }
 async priceVersion(c:PoolClient,id:string){await c.query('UPDATE products SET version=version+1 WHERE id=$1',[id]);}
 async applyPrice(c:PoolClient,id:string,price:string){await c.query('UPDATE products SET list_price=$2,version=version+1 WHERE id=$1',[id,price]);}
 async applyWarranty(c:PoolClient,id:string,policy:{versionCode:string;vehicleMonths:number;batteryMonths:number|null;motorMonths:number|null}){
  await c.query(`UPDATE products SET warranty_months=$2,battery_warranty_months=CASE WHEN EXISTS(SELECT 1 FROM electric_specs WHERE product_id=$1) THEN $3::int ELSE NULL END,warranty_policy_version=$4,version=version+1 WHERE id=$1`,[id,policy.vehicleMonths,policy.batteryMonths,policy.versionCode]);
  await this.specs.applyMotorWarranty(c,id,policy.motorMonths);
 }
 private async employee(c:PoolClient,actor:string,lock=false){if(!(await c.query(`SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' ${lock?'FOR SHARE':''}`,[actor])).rowCount)throw new ForbiddenException('Nhân viên không còn hoạt động.');}
 private async read<T>(actor:string,work:(c:PoolClient)=>Promise<T>){return this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.employee(c,actor);return work(c)});}
 async policies(actor:string){return this.read(actor,async c=>({policies:(await c.query(`SELECT version_code AS "versionCode",vehicle_months AS "vehicleMonths",battery_months AS "batteryMonths",motor_months AS "motorMonths",terms,effective_at AS "effectiveAt" FROM warranty_policies WHERE approved_by IS NOT NULL ORDER BY effective_at DESC,version_code`)).rows}));}
 async options(actor:string){return this.read(actor,async c=>({categories:(await c.query('SELECT id::text AS id,name,parent_id::text AS "parentId" FROM product_categories ORDER BY name,id')).rows,
  vehicleTypes:(await c.query('SELECT id::text AS id,code,name FROM vehicle_types ORDER BY id')).rows,brands:(await c.query("SELECT id::text AS id,name FROM brands WHERE status='ACTIVE' ORDER BY name,id")).rows}));}
 async list(actor:string,q:string,status:string,page:number){return this.read(actor,async c=>({... (await c.query(`WITH matches AS (SELECT id,sku,name,product_kind,status,version FROM products
  WHERE strpos(lower(sku||' '||name),lower($1))>0 AND ($2::text='' OR status=$2)) SELECT count(*)::int AS total,
  COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (SELECT id::text AS id,sku,name,product_kind AS "productKind",status,version FROM matches ORDER BY matches.id DESC LIMIT 20 OFFSET $3) r),'[]'::json) AS products FROM matches`,[q,status,(page-1)*20])).rows[0],page,pageSize:20}));}
 private async load(c:PoolClient,id:string){
  const row=(await c.query(`SELECT p.id::text AS id,p.sku,p.name,p.product_kind AS "productKind",p.category_id::text AS "categoryId",c.name AS category,
   p.brand_id::text AS "brandId",p.vehicle_type_id::text AS "vehicleTypeId",t.code AS "technicalType",p.status,p.version,COALESCE(p.description,'') AS description,COALESCE(p.color,'') AS color,
   p.list_price::text AS "listPrice",p.warranty_months AS "warrantyMonths",p.battery_warranty_months AS "batteryWarrantyMonths",p.warranty_policy_version AS "warrantyPolicyVersion"
   FROM products p JOIN product_categories c ON c.id=p.category_id LEFT JOIN vehicle_types t ON t.id=p.vehicle_type_id WHERE p.id=$1`,[id])).rows[0];
  if(!row)throw new NotFoundException('Không tìm thấy SKU.');
  const images=(await c.query(`SELECT id::text AS id,image_url AS "imageUrl",alt_text AS "altText",is_primary AS "isPrimary",sort_order AS "sortOrder" FROM product_images WHERE product_id=$1 ORDER BY sort_order,id`,[id])).rows;
  const approval=(await c.query(`SELECT id::text AS id,approval_type AS "approvalType",status,requested_version AS "requestedVersion",request_payload->>'approvalUseCase' AS "approvalUseCase",
   request_payload->'package'->>'proposedPrice' AS "proposedPrice",request_payload->'package'->>'effectiveAt' AS "effectiveAt",
   request_payload->'package'->'warrantyPolicy'->>'versionCode' AS "warrantyPolicyVersion"
   FROM approval_requests WHERE ref_type='products' AND ref_id=$1 ORDER BY approval_requests.id DESC LIMIT 1`,[id])).rows[0]??null;
  return {...row,...await this.specs.read(c,id),images,approval};
 }
 async detail(actor:string,id:string){return this.read(actor,c=>this.load(c,id));}
 async snapshot(c:PoolClient,id:string){return this.load(c,id);}
 private async writable(c:PoolClient,id:string,version:number){
  const row=(await c.query('SELECT status,version FROM products WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!row)throw new NotFoundException('Không tìm thấy SKU.');
  if(row.status!=='DRAFT'||row.version!==version)throw new ConflictException('Chỉ sửa SKU nháp đúng phiên bản.');
  const refs=await c.query(`SELECT 1 WHERE EXISTS(SELECT 1 FROM purchase_order_items WHERE product_id=$1) OR EXISTS(SELECT 1 FROM order_items WHERE product_id=$1)
   OR EXISTS(SELECT 1 FROM vehicle_units WHERE product_id=$1) OR EXISTS(SELECT 1 FROM stock_movements WHERE product_id=$1)
   OR EXISTS(SELECT 1 FROM inventories WHERE product_id=$1 AND (quantity_on_hand<>0 OR reserved_quantity<>0 OR quarantine_quantity<>0))
   OR EXISTS(SELECT 1 FROM approval_requests WHERE ref_type='products' AND ref_id=$1 AND status IN ('DRAFT','SUBMITTED','PENDING'))`,[id]);
  if(refs.rowCount)throw new ConflictException('SKU đã có nghiệp vụ hoặc đề xuất đang xử lý; cần đối soát.');return this.load(c,id);
 }
 private async operation(actor:string,key:string,payload:unknown,work:(c:PoolClient)=>Promise<Record<string,unknown>>){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
  const operationKey=`UC26:${key.toLowerCase()}`,fingerprint=createHash('sha256').update(JSON.stringify({actor,payload})).digest('hex');
  try{return await this.tx.run(async c=>{await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);await this.employee(c,actor,true);
   const prior=(await c.query("SELECT after_json FROM audit_logs WHERE action='PRODUCT_DRAFT_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1",[operationKey])).rows[0];
   if(prior){if(prior.after_json.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');return prior.after_json.result;}
   const result=await work(c);await c.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,after_json) VALUES ($1,'PRODUCT_DRAFT_OPERATION','products',$2,$3::jsonb)`,[actor,result.id,JSON.stringify({operationKey,fingerprint,payload,result})]);return result;
  });}catch(error){if((error as {code?:string}).code==='23505')throw new ConflictException('SKU hoặc thứ tự/ảnh đã tồn tại.');throw error;}
 }
 private fields(input:ProductDraftDto){
  purchaseId(input.categoryId);if(input.brandId!==null)purchaseId(input.brandId);if(input.vehicleTypeId!==null)purchaseId(input.vehicleTypeId);
  const data={sku:input.sku.trim(),name:input.name.trim(),productKind:input.productKind,categoryId:input.categoryId,brandId:input.brandId,vehicleTypeId:input.vehicleTypeId,
   description:input.description.trim(),color:input.color.trim(),bicycleSpecs:input.bicycleSpecs??null,electricSpecs:input.electricSpecs??null};
  if(!data.sku||!data.name||/[\x00-\x1f\x7f]/.test(data.sku+data.name+data.color)||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(data.description))throw new BadRequestException('Thông tin SKU không hợp lệ.');
  if((data.productKind==='VEHICLE')!==(data.vehicleTypeId!==null))throw new BadRequestException('Nhóm SKU và loại xe không khớp.');return data;
 }
 private async references(c:PoolClient,input:ReturnType<ProductDraftsService['fields']>){
  if(!(await c.query('SELECT id FROM product_categories WHERE id=$1 FOR SHARE',[input.categoryId])).rowCount)throw new ConflictException('Danh mục không tồn tại.');
  if(input.brandId&&!(await c.query("SELECT id FROM brands WHERE id=$1 AND status='ACTIVE' FOR SHARE",[input.brandId])).rowCount)throw new ConflictException('Thương hiệu không còn hoạt động.');
  const type=input.vehicleTypeId?(await c.query('SELECT code FROM vehicle_types WHERE id=$1 FOR SHARE',[input.vehicleTypeId])).rows[0]?.code:null;
  if(input.vehicleTypeId&&!type)throw new ConflictException('Loại xe không tồn tại.');this.specs.validate(type,input.bicycleSpecs,input.electricSpecs);
 }
 async create(actor:string,input:ProductDraftDto,key:string){const data=this.fields(input);return this.operation(actor,key,{action:'CREATE_DRAFT',...data},async c=>{
  await this.references(c,data);const row=(await c.query(`INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,list_price,status,description,color)
   VALUES ($1,$2,$3,$4,$5,$6,0,'DRAFT',$7,$8) RETURNING id::text AS id`,[data.sku,data.name,data.productKind,data.categoryId,data.brandId,data.vehicleTypeId,data.description||null,data.color||null])).rows[0];
  await this.specs.replace(c,row.id,data.bicycleSpecs,data.electricSpecs);return this.load(c,row.id);
 });}
 async update(actor:string,id:string,input:UpdateProductDraftDto,key:string){const data=this.fields(input),reason=input.reason.trim();if(reason.length<5)throw new BadRequestException('Cần lý do thay đổi.');return this.operation(actor,key,{action:'EDIT_DRAFT',id,...data,expectedVersion:input.expectedVersion,reason},async c=>{
  const before=await this.writable(c,id,input.expectedVersion);await this.references(c,data);
  await c.query(`UPDATE products SET sku=$2,name=$3,product_kind=$4,category_id=$5,brand_id=$6,vehicle_type_id=$7,description=$8,color=$9,version=version+1 WHERE id=$1`,[id,data.sku,data.name,data.productKind,data.categoryId,data.brandId,data.vehicleTypeId,data.description||null,data.color||null]);
  await this.specs.replace(c,id,data.bicycleSpecs,data.electricSpecs);return {...await this.load(c,id),before};
 });}
 async addImage(actor:string,id:string,input:DraftImageDto,key:string){let url:URL;try{url=new URL(input.imageUrl)}catch{throw new BadRequestException('URL ảnh không hợp lệ.')}
  const alt=input.altText.trim();if(url.protocol!=='https:'||url.username||url.password||!alt||/[\x00-\x1f\x7f]/.test(alt))throw new BadRequestException('Liên kết ảnh/alt không hợp lệ.');
  return this.operation(actor,key,{action:'ADD_IMAGE_REFERENCE',id,...input,imageUrl:url.href,altText:alt},async c=>{
   await this.writable(c,id,input.expectedVersion);const existing=(await c.query('SELECT count(*)::int AS count,COALESCE(max(sort_order),0)::int AS maximum FROM product_images WHERE product_id=$1',[id])).rows[0];
   if(existing.count>=20||existing.maximum>=2147483647)throw new ConflictException('Vượt giới hạn 20 ảnh tham chiếu.');const primary=input.isPrimary||existing.count===0;
   if(primary)await c.query('UPDATE product_images SET is_primary=false WHERE product_id=$1 AND is_primary',[id]);
   await c.query(`INSERT INTO product_images(product_id,image_url,storage_key,alt_text,is_primary,sort_order) VALUES ($1,$2,$3,$4,$5,$6)`,[id,url.href,`reference:${key.toLowerCase()}`,alt,primary,existing.maximum+1]);
   await c.query('UPDATE products SET version=version+1 WHERE id=$1',[id]);return this.load(c,id);
  });
 }
 async removeImage(actor:string,id:string,imageId:string,version:number,key:string){return this.operation(actor,key,{action:'REMOVE_IMAGE_REFERENCE',id,imageId,expectedVersion:version},async c=>{
  const before=await this.writable(c,id,version);const removed=await c.query('DELETE FROM product_images WHERE id=$1 AND product_id=$2 RETURNING is_primary',[imageId,id]);if(!removed.rowCount)throw new NotFoundException('Ảnh không thuộc SKU này.');
  if(removed.rows[0].is_primary)await c.query('UPDATE product_images SET is_primary=true WHERE id=(SELECT id FROM product_images WHERE product_id=$1 ORDER BY sort_order,id LIMIT 1)',[id]);
  await c.query('UPDATE products SET version=version+1 WHERE id=$1',[id]);return {...await this.load(c,id),before};
 });}
 async submitPrice(actor:string,id:string,input:SubmitPriceChangeDto,key:string){
  const reason=input.reason.trim(),date=new Date(input.effectiveAt);
  if(reason.length<5||/[\x00-\x1f\x7f]/.test(reason)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(input.effectiveAt)||!Number.isFinite(date.getTime()))throw new BadRequestException('Cần lý do và thời điểm có múi giờ hợp lệ.');
  const [whole,fraction='']=input.proposedPrice.split('.'),price=`${whole}.${fraction.padEnd(2,'0')}`;
  return this.operation(actor,key,{action:'SUBMIT_PRICE_CHANGE',id,...input,proposedPrice:price,effectiveAt:date.toISOString(),reason},async c=>{
   const before=await this.lockedSnapshot(c,id);
   if(before.status!=='ACTIVE'||before.version!==input.expectedVersion||before.listPrice===price)throw new ConflictException('Cần SKU đang bán, đúng phiên bản và giá đề xuất khác giá hiện tại.');
   await this.references(c,this.fields(before));
   if(!(await c.query('SELECT 1 WHERE $1::timestamptz>clock_timestamp()',[date.toISOString()])).rowCount)throw new ConflictException('Thời điểm hiệu lực phải ở tương lai.');
   if((await c.query('SELECT 1 FROM product_price_history WHERE product_id=$1 AND applied_at IS NULL',[id])).rowCount)throw new ConflictException('SKU đã có lịch giá chưa áp dụng.');
   const policy=before.warrantyPolicyVersion?(await c.query(`SELECT version_code AS "versionCode",vehicle_months AS "vehicleMonths",battery_months AS "batteryMonths",motor_months AS "motorMonths",terms,maintenance_schedule AS "maintenanceSchedule",effective_at AS "effectiveAt" FROM warranty_policies WHERE version_code=$1 FOR SHARE`,[before.warrantyPolicyVersion])).rows[0]:null;
   if(before.warrantyPolicyVersion&&!policy)throw new ConflictException('Thiếu chính sách bảo hành hiện tại; cần đối soát.');
   await this.approvals.create(c,{id,actor,version:before.version+1,price,reason,type:'PRODUCT_PRICE_CHANGE',package:{mode:'PRICE_ONLY',technical:before,proposedPrice:price,effectiveAt:date.toISOString(),warrantyPolicy:policy}});
   await this.priceVersion(c,id);return {...await this.load(c,id),before};
  });
 }
 async submitWarranty(actor:string,id:string,input:SubmitWarrantyChangeDto,key:string){
  if((input.warrantyPolicyVersion===undefined)===(input.newWarrantyPolicy===undefined))throw new BadRequestException('Chọn đúng một chính sách đã duyệt hoặc đề xuất phiên bản mới.');
  const reason=input.reason.trim(),date=new Date(input.effectiveAt);
  if(reason.length<5||/[\x00-\x1f\x7f]/.test(reason)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(input.effectiveAt)||!Number.isFinite(date.getTime()))throw new BadRequestException('Cần lý do và thời điểm có múi giờ hợp lệ.');
  return this.operation(actor,key,{action:'SUBMIT_WARRANTY_CHANGE',id,...input,reason,effectiveAt:date.toISOString()},async c=>{
   const before=await this.lockedSnapshot(c,id);
   if(before.status!=='ACTIVE'||before.version!==input.expectedVersion)throw new ConflictException('Cần SKU đang bán và đúng phiên bản.');
   await this.references(c,this.fields(before));
   if(!(await c.query('SELECT 1 WHERE $1::timestamptz>clock_timestamp()',[date.toISOString()])).rowCount)throw new ConflictException('Thời điểm hiệu lực phải ở tương lai.');
   if((await c.query('SELECT 1 FROM product_price_history WHERE product_id=$1 AND applied_at IS NULL',[id])).rowCount)throw new ConflictException('SKU đã có lịch giá chưa áp dụng.');
   const policy=input.newWarrantyPolicy?this.policyVersions.freeze(input.newWarrantyPolicy,date.toISOString()):(await c.query(`SELECT version_code AS "versionCode",vehicle_months AS "vehicleMonths",battery_months AS "batteryMonths",motor_months AS "motorMonths",terms,maintenance_schedule AS "maintenanceSchedule",effective_at AS "effectiveAt" FROM warranty_policies WHERE version_code=$1 AND approved_by IS NOT NULL AND effective_at<=$2 FOR SHARE`,[input.warrantyPolicyVersion,date.toISOString()])).rows[0];
   if(input.newWarrantyPolicy)await this.policyVersions.available(c,policy.versionCode);
   if(!policy||policy.versionCode===before.warrantyPolicyVersion)throw new ConflictException('Cần phiên bản bảo hành khác, đã duyệt và có hiệu lực vào ngày đề xuất.');
   await this.approvals.create(c,{id,actor,version:before.version+1,price:before.listPrice,reason,type:'PRODUCT_WARRANTY_CHANGE',package:{mode:'WARRANTY_ONLY',technical:before,proposedPrice:before.listPrice,effectiveAt:date.toISOString(),...(input.newWarrantyPolicy?{warrantyPolicySource:'PROPOSED'}:{}),warrantyPolicy:policy}});
   await this.priceVersion(c,id);return {...await this.load(c,id),before};
  });
 }
 async submit(actor:string,id:string,input:SubmitProductDraftDto,key:string){
  if((input.warrantyPolicyVersion===undefined)===(input.newWarrantyPolicy===undefined))throw new BadRequestException('Chọn đúng một chính sách đã duyệt hoặc đề xuất phiên bản mới.');
  const reason=input.reason.trim(),date=new Date(input.effectiveAt);
  if(reason.length<5||!input.imagesMatchSku||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(input.effectiveAt)||!Number.isFinite(date.getTime()))throw new BadRequestException('Cần lý do, thời điểm có múi giờ và xác nhận ảnh đúng SKU.');
  const [whole,fraction='']=input.proposedPrice.split('.'),price=`${whole}.${fraction.padEnd(2,'0')}`;
  return this.operation(actor,key,{action:'SUBMIT_ACTIVATION',id,...input,reason,proposedPrice:price,effectiveAt:date.toISOString()},async c=>{
   const before=await this.writable(c,id,input.expectedVersion);
   if(date.getTime()<=Number((await c.query('SELECT extract(epoch FROM clock_timestamp())*1000 AS now')).rows[0].now))throw new ConflictException('Thời điểm hiệu lực đề xuất phải ở tương lai.');
   await this.references(c,this.fields(before));
   const complete=(value:Record<string,unknown>|null)=>value&&Object.values(value).every(v=>v!==null&&v!==undefined&&(typeof v!=='string'||v.trim().length>0));
   if(!before.description.trim()||!before.color.trim()||!before.images.length||!before.images.some((i:{isPrimary:boolean})=>i.isPrimary)||
    (['BICYCLE','E_BICYCLE'].includes(before.technicalType)&&!complete(before.bicycleSpecs))||
    (['E_BICYCLE','E_MOTORBIKE'].includes(before.technicalType)&&!complete(before.electricSpecs)))throw new ConflictException('Cần mô tả, màu, ảnh chính và đủ thông số theo loại xe trước khi trình.');
   const policy=input.newWarrantyPolicy?this.policyVersions.freeze(input.newWarrantyPolicy,date.toISOString()):(await c.query(`SELECT version_code AS "versionCode",vehicle_months AS "vehicleMonths",battery_months AS "batteryMonths",motor_months AS "motorMonths",terms,maintenance_schedule AS "maintenanceSchedule",effective_at AS "effectiveAt" FROM warranty_policies WHERE version_code=$1 AND approved_by IS NOT NULL AND effective_at<=$2 FOR SHARE`,[input.warrantyPolicyVersion,date.toISOString()])).rows[0];
   if(input.newWarrantyPolicy)await this.policyVersions.available(c,policy.versionCode);
   if(!policy)throw new ConflictException('Chính sách bảo hành đã duyệt không tồn tại hoặc chưa hiệu lực vào ngày đề xuất.');
   const version=before.version+1;
   await this.approvals.create(c,{id,actor,version,price,reason,package:{technical:before,proposedPrice:price,effectiveAt:date.toISOString(),...(input.newWarrantyPolicy?{warrantyPolicySource:"PROPOSED"}:{}),warrantyPolicy:policy,imagesMatchSku:true,imageAttestationBy:actor}});
   await c.query("UPDATE products SET status='PENDING_APPROVAL',version=version+1 WHERE id=$1",[id]);
   return {...await this.load(c,id),before};
  });
 }

}
