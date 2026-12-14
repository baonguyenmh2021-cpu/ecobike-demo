import {BadRequestException,ConflictException,ForbiddenException,Injectable} from '@nestjs/common';
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {TransactionService} from '../../database/transaction.service';
import {SessionService} from '../auth/session.service';
import {RBAC_GRAPH_LOCK_KEY} from '../rbac/rbac.service';
import {guestCartToken} from './carts.service';
import {CartTransferDto} from './dto/cart-transfer.dto';
const ordered=(value:unknown):unknown=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,ordered(v)])):value;
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(ordered(JSON.parse(JSON.stringify(value))))).digest('hex');
@Injectable()
export class CartTransferService {
  constructor(private readonly tx:TransactionService,private readonly sessions:SessionService){}
  private async authorize(c:PoolClient,actor:string,token:string|null,lock=false){
    if(lock){await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[RBAC_GRAPH_LOCK_KEY]);await c.query('SELECT id FROM users WHERE id=$1 FOR SHARE',[actor]);}
    await this.sessions.requireFullSessionOnClient(c,token,actor);
    const customer=(await c.query(`SELECT x.id::text AS id FROM customers x JOIN users u ON u.id=x.user_id WHERE x.user_id=$1 AND u.status='ACTIVE' AND NOT u.must_change_password ${lock?'FOR SHARE OF x':''}`,[actor])).rows[0];
    if(!customer)throw new ForbiddenException('Cần tài khoản có hồ sơ khách hàng đang hoạt động.');return customer.id as string;
  }
  private async source(c:PoolClient,customerId:string,guest:string|null,lock=false){
    if(!guest)return {available:false,snapshot:null,items:[],accountCart:null,guestCart:null};
    const guestHash=createHash('sha256').update(guest).digest('hex');
    const hint=(await c.query('SELECT id::text AS id FROM carts WHERE guest_token_hash=$1',[guestHash])).rows[0];
    if(!hint)return {available:false,snapshot:null,items:[],accountCart:null,guestCart:null};
    if(lock)await c.query(`INSERT INTO carts(customer_id) VALUES($1) ON CONFLICT(customer_id) WHERE customer_id IS NOT NULL DO NOTHING`,[customerId]);
    const carts=(await c.query(`SELECT c.id::text AS id,c.customer_id::text AS customer,c.expires_at::text AS expires,c.expires_at>clock_timestamp() AS live,c.guest_token_hash=$3 AS matches FROM carts c WHERE c.id=$1 OR c.customer_id=$2 ORDER BY c.id ${lock?'FOR UPDATE OF c':''}`,[hint.id,customerId,guestHash])).rows;
    const from=carts.find(x=>x.id===hint.id&&x.customer===null&&x.matches),to=carts.find(x=>x.customer===customerId);
    if(!from||!from.live)return {available:false,snapshot:null,items:[],accountCart:to?.id??null,guestCart:null};
    const cartIds=[from.id,...(to?[to.id]:[])];
    if(lock){
      await c.query(`SELECT p.id FROM products p WHERE p.id IN(SELECT product_id FROM cart_items WHERE cart_id=ANY($1::bigint[])) ORDER BY p.id FOR SHARE`,[cartIds]);
      await c.query(`SELECT i.product_id FROM inventories i WHERE i.product_id IN(SELECT product_id FROM cart_items WHERE cart_id=ANY($1::bigint[])) ORDER BY i.product_id FOR SHARE`,[cartIds]);
    }
    const rows=(await c.query(`SELECT i.id::text AS id,i.cart_id::text AS cart,i.product_id::text AS product,i.quantity,p.sku,p.name,p.status,p.list_price::text AS price,
      s.version AS "stockVersion",GREATEST(COALESCE(s.quantity_on_hand-s.reserved_quantity-s.quarantine_quantity,0),0)::int AS available
      FROM cart_items i JOIN products p ON p.id=i.product_id LEFT JOIN inventories s ON s.product_id=p.id WHERE i.cart_id=ANY($1::bigint[]) ORDER BY i.id`,[cartIds])).rows;
    const guestRows=rows.filter(r=>r.cart===from.id),accountRows=rows.filter(r=>r.cart!==from.id);
    // Account cart creation alone does not invalidate an empty preview. The
    // customer owner and every existing line, not an absent cart ID, are bound.
    const snapshot=hash({customerId,guestCart:from.id,expires:from.expires,guestRows,accountRows});
    const items=guestRows.map(g=>({sku:g.sku,name:g.name,guestQuantity:g.quantity,accountQuantity:accountRows.find(a=>a.product===g.product)?.quantity??0,unitPrice:g.price,available:g.available,canTransfer:g.status==='ACTIVE'&&g.available>0}));
    return {available:items.length>0,snapshot,items,accountCart:to?.id??null,guestCart:from.id,guestRows};
  }
  preview(actor:string,token:string|null,cookie:string|undefined){return this.tx.run(async c=>{
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');const customer=await this.authorize(c,actor,token),s=await this.source(c,customer,guestCartToken(cookie));
    return {accountUserId:actor,available:s.available,snapshot:s.snapshot,items:s.items};
  });}
  private async requireGuest(c:PoolClient,id:string,guest:string){
    // A locking SELECT may evaluate a volatile projection before its lock wait.
    // Recheck actual expiry on a new statement under the acquired cart lock.
    if(!(await c.query(`SELECT id FROM carts WHERE id=$1 AND customer_id IS NULL AND guest_token_hash=$2 AND expires_at>clock_timestamp()`,[id,createHash('sha256').update(guest).digest('hex')])).rowCount)throw new ConflictException('Giỏ khách đã hết hạn hoặc đổi quyền sở hữu; chưa chuyển dòng nào.');
  }
  transfer(input:CartTransferDto,key:string,actor:string,token:string|null,cookie:string|undefined){
    if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(key))throw new BadRequestException('Cần khóa thao tác UUID.');
    const guest=guestCartToken(cookie);if(!guest)throw new ConflictException('Không còn giỏ khách trong trình duyệt này.');
    const lines=input.lines.map(l=>({sku:l.sku,quantity:l.quantity})).sort((a,b)=>a.sku.localeCompare(b.sku));
    if(new Set(lines.map(l=>l.sku)).size!==lines.length)throw new BadRequestException('Không chọn trùng SKU.');
    const fingerprint=hash({actor,guest:hash(guest),expectedSnapshot:input.expectedSnapshot,lines}),operationKey=`CART_TRANSFER:${key.toLowerCase()}`;
    return this.tx.run(async c=>{
      await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[operationKey]);const customer=await this.authorize(c,actor,token,true);
      const previous=(await c.query(`SELECT a.user_id::text AS actor,a.after_json AS proof FROM audit_logs a WHERE a.action='CART_TRANSFERRED' AND a.entity='carts' AND a.after_json->>'operationKey'=$1 ORDER BY a.id LIMIT 1`,[operationKey])).rows[0];
      if(previous){if(previous.actor!==actor||previous.proof.fingerprint!==fingerprint)throw new ConflictException('Khóa thao tác đã dùng với dữ liệu khác.');return previous.proof.result;}
      const s=await this.source(c,customer,guest,true);
      if(!s.available||s.snapshot!==input.expectedSnapshot||!s.accountCart||!s.guestCart)throw new ConflictException('Giỏ hàng đã đổi hoặc hết hạn; xem lại trước khi chuyển.');
      for(const line of lines){const item=s.items.find(i=>i.sku===line.sku);if(!item||!item.canTransfer||line.quantity>item.available)throw new ConflictException('Sản phẩm không còn phù hợp với số lượng đã chọn.');}
      await this.requireGuest(c,s.guestCart,guest);
      const before=[];
      for(const line of lines){const row=s.guestRows!.find(r=>r.sku===line.sku)!;before.push({sku:line.sku,guestQuantity:row.quantity,accountQuantity:s.items.find(i=>i.sku===line.sku)!.accountQuantity});
        await c.query(`INSERT INTO cart_items(cart_id,product_id,quantity) VALUES($1,$2,$3) ON CONFLICT(cart_id,product_id) DO UPDATE SET quantity=EXCLUDED.quantity`,[s.accountCart,row.product,line.quantity]);
        if((await c.query('DELETE FROM cart_items WHERE id=$1 AND cart_id=$2',[row.id,s.guestCart])).rowCount!==1)throw new ConflictException('Dòng giỏ khách đã thay đổi.');
      }
      await this.authorize(c,actor,token);
      await this.requireGuest(c,s.guestCart,guest);
      const result={changed:true,transferred:lines.length,items:lines};
      await c.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json) VALUES($1,'CART_TRANSFERRED','carts',$2,$3::jsonb,$4::jsonb)`,[actor,s.accountCart,JSON.stringify(before),JSON.stringify({operationKey,fingerprint,fromCartId:s.guestCart,result})]);return result;
    });
  }
}
