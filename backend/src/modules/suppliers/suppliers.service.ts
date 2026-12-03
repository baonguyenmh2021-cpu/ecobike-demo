import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {SupplierFieldsDto,UpdateSupplierDto} from './suppliers.dto';
type Supplier={id:string;code:string;name:string;status:string|null};
@Injectable()
export class SuppliersService {
  constructor(private readonly tx:TransactionService){}
  private async employee(client:PoolClient,actor:string,lock=false){if(!(await client.query(`SELECT id FROM employees WHERE user_id=$1 AND status='ACTIVE' ${lock?'FOR SHARE':''}`,[actor])).rowCount)throw new ForbiddenException('Nhân viên không còn hoạt động.');}
  private async read<T>(actor:string,work:(client:PoolClient)=>Promise<T>){return this.tx.run(async client=>{await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');await this.employee(client,actor);return work(client)});}
  async list(actor:string,q:string,status:string,page:number){return this.read(actor,async client=>(await client.query(`WITH matches AS (
    SELECT id,code,name,status FROM suppliers WHERE strpos(lower(code||' '||name),lower($1))>0 AND
      ($2::text='' OR status=$2 OR ($2='UNSPECIFIED' AND status IS NULL)))
    SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (
      SELECT id::text AS id,code,name,status FROM matches ORDER BY id DESC LIMIT 20 OFFSET $3) r),'[]'::json) AS suppliers FROM matches`,[q,status,(page-1)*20])).rows[0]);}
  private revision(row:Supplier,operationKey:string){return createHash('sha256').update(JSON.stringify({row,operationKey})).digest('hex');}
  private async load(client:PoolClient,id:string,lock=false){
    const row=(await client.query<Supplier>(`SELECT id::text AS id,code,name,status FROM suppliers WHERE id=$1 ${lock?'FOR UPDATE':''}`,[id])).rows[0];
    if(!row)throw new NotFoundException('Không tìm thấy nhà cung cấp.');
    const prior=(await client.query(`SELECT after_json->>'operationKey' AS key FROM audit_logs WHERE action='SUPPLIER_OPERATION'
      AND entity='suppliers' AND entity_id=$1 ORDER BY id DESC LIMIT 1`,[id])).rows[0];
    return {...row,revision:this.revision(row,prior?.key??'')};
  }
  async detail(actor:string,id:string){return this.read(actor,client=>this.load(client,id));}
  async history(actor:string,id:string,kind:string,page:number){return this.read(actor,async client=>{
    const supplier=await this.load(client,id);let sql:string;
    if(kind==='orders')sql=`SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (
      SELECT id::text AS id,code,status,total_amount::text AS total,approved_at AS "approvedAt",created_at AS "createdAt"
      FROM purchase_orders WHERE supplier_id=$1 ORDER BY id DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS rows FROM purchase_orders WHERE supplier_id=$1`;
    else if(kind==='debts')sql=`WITH matches AS (SELECT d.*,
      CASE WHEN paid_amount<=total_amount THEN (total_amount-paid_amount)::text ELSE NULL END AS outstanding,
      (paid_amount<=total_amount) AS "balanceValid",
      CASE WHEN source_type='PURCHASE_ORDER' THEN EXISTS(SELECT 1 FROM purchase_orders p WHERE p.id=d.source_id AND p.supplier_id=$1)
        WHEN source_type='GOODS_RECEIPT' THEN EXISTS(SELECT 1 FROM goods_receipts g JOIN purchase_orders p ON p.id=g.purchase_order_id WHERE g.id=d.source_id AND p.supplier_id=$1)
        ELSE false END AS "sourceMatches" FROM debts d WHERE party_type='SUPPLIER' AND supplier_id=$1)
      SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (
        SELECT id::text AS id,source_type AS "sourceType",source_id::text AS "sourceId",status,total_amount::text AS total,
          paid_amount::text AS paid,outstanding,"balanceValid","sourceMatches",due_at AS "dueAt" FROM matches ORDER BY id DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS rows FROM matches`;
    else sql=`WITH matches AS (SELECT s.*,p.code AS "purchaseOrderCode" FROM shipments s JOIN purchase_orders p ON p.id=s.purchase_order_id WHERE p.supplier_id=$1 AND s.shipment_type='INBOUND')
      SELECT count(*)::int AS total,COALESCE((SELECT json_agg(r ORDER BY r.id::bigint DESC) FROM (
        SELECT id::text AS id,tracking_code AS "trackingCode","purchaseOrderCode",status,delivered_at AS "deliveredAt",proof_url AS "proofUrl"
        FROM matches ORDER BY id DESC LIMIT 20 OFFSET $2) r),'[]'::json) AS rows FROM matches`;
    return {supplier,...(await client.query(sql,[id,(page-1)*20])).rows[0],kind,page,pageSize:20};
  });}
  private fields(input:SupplierFieldsDto){const code=input.code.trim(),name=input.name.trim();if(!code||!name||/[\x00-\x1f\x7f]/.test(code+name))throw new BadRequestException('Mã và tên không được trống hoặc chứa ký tự điều khiển.');return {code,name,status:input.status};}
  async save(actor:string,input:SupplierFieldsDto|UpdateSupplierDto,key:string,id:string|null){
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))throw new BadRequestException('Cần Idempotency-Key dạng UUID.');
    const fields=this.fields(input),edit=id?input as UpdateSupplierDto:null,reason=edit?.reason.trim();
    if(edit&&(!reason||reason.length<5||/[\x00-\x1f\x7f]/.test(reason)))throw new BadRequestException('Cần lý do thay đổi hợp lệ.');
    const payload={id,...fields,...(edit?{expectedRevision:edit.expectedRevision,reason}:{})},operationKey=`UC47:${key.toLowerCase()}`,
      fingerprint=createHash('sha256').update(JSON.stringify({actor,payload})).digest('hex');
    try{return await this.tx.run(async client=>{
      await client.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);await this.employee(client,actor,true);
      const prior=(await client.query("SELECT after_json FROM audit_logs WHERE action='SUPPLIER_OPERATION' AND after_json->>'operationKey'=$1 ORDER BY id DESC LIMIT 1",[operationKey])).rows[0];
      if(prior){if(prior.after_json.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');return prior.after_json.result;}
      const before=id?await this.load(client,id,true):null;
      if(before&&before.revision!==edit!.expectedRevision)throw new ConflictException('Nhà cung cấp đã thay đổi; tải lại trước khi sửa.');
      if(before&&before.code===fields.code&&before.name===fields.name&&before.status===fields.status)throw new ConflictException('Chưa có thay đổi để lưu.');
      const saved=(await client.query<Supplier>(id?'UPDATE suppliers SET code=$2,name=$3,status=$4 WHERE id=$1 RETURNING id::text AS id,code,name,status':
        'INSERT INTO suppliers(code,name,status) VALUES ($1,$2,$3) RETURNING id::text AS id,code,name,status',id?[id,fields.code,fields.name,fields.status]:[fields.code,fields.name,fields.status])).rows[0];
      const result={...saved,revision:this.revision(saved,operationKey)};
      await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json) VALUES ($1,'SUPPLIER_OPERATION','suppliers',$2,$3::jsonb,$4::jsonb)`,
        [actor,saved.id,JSON.stringify(before),JSON.stringify({operationKey,fingerprint,payload,result})]);return result;
    });}catch(error){if((error as {code?:string}).code==='23505')throw new ConflictException('Mã nhà cung cấp đã tồn tại.');throw error;}
  }
}
