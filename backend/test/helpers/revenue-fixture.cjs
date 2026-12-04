const {randomUUID}=require('node:crypto');
async function revenueFixture(db,actor,options={}){
 const name=(await db.query('SELECT current_database() name')).rows[0].name;
 if(!/^ecobike_test_codex_[a-z0-9_]+$/.test(name)||name!==process.env.DB_NAME||!['localhost','127.0.0.1'].includes(process.env.DB_HOST))throw Error('unsafe revenue fixture database');
 const key='REV-'+randomUUID(),product=(await db.query("SELECT id FROM products WHERE product_kind='ACCESSORY' ORDER BY id LIMIT 1")).rows[0].id;
 // A unique far-future calendar month avoids historical fixtures, without deleting any rows.
 const allocator=db.acquireClient?await db.acquireClient():await db.connect();let allocated;
 try{await allocator.query('BEGIN');await allocator.query("SELECT pg_advisory_xact_lock(hashtextextended('ecobike:revenue-test-period',0))");
  // Leave two empty months: an exclusive-end boundary fixture belongs to the following month.
  allocated=(await allocator.query("SELECT COALESCE(max((after_json->>'month')::int),2399)+3 AS month FROM audit_logs WHERE action='REVENUE_TEST_PERIOD' AND entity='test_fixtures'")).rows[0].month;
  await allocator.query("INSERT INTO audit_logs(user_id,action,entity,after_json) VALUES ($1,'REVENUE_TEST_PERIOD','test_fixtures',$2::json)",[actor,JSON.stringify({month:allocated})]);await allocator.query('COMMIT');
 }catch(e){await allocator.query('ROLLBACK');throw e;}finally{allocator.release();}
 const base=new Date(Date.UTC(2200,allocated,1)),year=base.getUTCFullYear(),month=String(base.getUTCMonth()+1).padStart(2,'0'),from=`${year}-${month}-01`,next=new Date(base);next.setUTCMonth(next.getUTCMonth()+1);const to=next.toISOString().slice(0,10);
 const instant=(day)=>`${year}-${month}-${String(day).padStart(2,'0')}T00:00:00Z`;
 async function order(channel,at,amount='100.00',placed=instant(2),lineDiscount='0',using=db){
  const row=(await using.query(`INSERT INTO orders(code,channel,status,payment_status,receiver_name,subtotal,discount_amount,shipping_fee,tax_amount,total_amount,placed_at,fulfillment_method,delivered_at,completed_at)
   VALUES ($1,$2::text,CASE WHEN $2::text='POS' THEN 'COMPLETED' ELSE 'DELIVERED' END,'UNPAID','Private buyer must not leak',$3::numeric,10,7,9,$3::numeric+6,$4,'DELIVERY',CASE WHEN $2::text='ONLINE' THEN $5::timestamptz ELSE NULL END,CASE WHEN $2::text='POS' THEN $5::timestamptz ELSE NULL END) RETURNING id::text id,code`,[key.slice(0,8)+'-'+randomUUID(),channel,amount,placed,at])).rows[0];
  row.item=(await using.query('INSERT INTO order_items(order_id,product_id,quantity,unit_price,discount_amount,tax_amount,sku_snapshot,name_snapshot,cogs_amount) VALUES ($1,$2,2,$3::numeric/2,$5,9,$4,$4,123) RETURNING id::text id',[row.id,product,amount,key,lineDiscount])).rows[0].id;return row;
 }
 const online=await order('ONLINE',instant(3)),pos=await order('POS',instant(4),'200.00');
 const unfulfilled=await order('ONLINE',null);await db.query("UPDATE orders SET status='HANDED_OVER' WHERE id=$1",[unfulfilled.id]);
 const returned=(await db.query(`INSERT INTO return_requests(code,order_id,order_item_id,request_type,requested_qty,approved_qty,status,qc_status,completed_at,net_return_amount,tax_return_amount,cogs_reversal_amount)
  VALUES ($1,$2,$3,'RETURN',1,1,'COMPLETED','PASSED',$4,20,2,$5) RETURNING id::text id`,[key,online.id,online.item,instant(5),options.returnCost??null])).rows[0];
 async function cash(order,kind,at,amount){
  const source=kind==='IN'?'PAYMENT':'REFUND',table=kind==='IN'?'payments':'refunds';let id;
  if(kind==='IN')id=(await db.query("INSERT INTO payments(order_id,method,amount,status,idempotency_key,paid_at) VALUES ($1,'BANK_TRANSFER',$2,'SUCCESS',$3,$4) RETURNING id",[order.id,amount,key+randomUUID(),at])).rows[0].id;
  else id=(await db.query("INSERT INTO refunds(order_id,payment_id,amount,status,refund_key,completed_at) VALUES ($1,$2,$3,'SUCCESS',$4,$5) RETURNING id",[order.id,order.payment,amount,key+randomUUID(),at])).rows[0].id;
  await db.query("INSERT INTO cash_transactions(txn_type,amount,txn_date,cash_account,source_type,source_id,operation_key,status,created_by) VALUES ($1,$2,$3,'BANK',$4,$5,$6,'POSTED',$7)",[kind,amount,at,source,id,key+randomUUID(),actor]);
  if(table==='payments')order.payment=id;return id;
 }
 await cash(online,'IN',instant(1),'106.00');await cash(online,'OUT',instant(6),'22.00');
 const before=async()=>({orders:(await db.query('SELECT * FROM orders WHERE id=ANY($1::bigint[]) ORDER BY id',[[online.id,pos.id,unfulfilled.id]])).rows,returns:(await db.query('SELECT * FROM return_requests WHERE id=$1',[returned.id])).rows,
  payments:(await db.query('SELECT * FROM payments WHERE order_id=$1 ORDER BY id',[online.id])).rows,
  refunds:(await db.query('SELECT * FROM refunds WHERE order_id=$1 ORDER BY id',[online.id])).rows,
  cash:(await db.query("SELECT * FROM cash_transactions WHERE (source_type='PAYMENT' AND source_id IN (SELECT id FROM payments WHERE order_id=$1)) OR (source_type='REFUND' AND source_id IN (SELECT id FROM refunds WHERE order_id=$1)) ORDER BY id",[online.id])).rows,
  audit:(await db.query('SELECT count(*)::text AS n FROM audit_logs')).rows[0].n});
 return {key,from,to,instant,online,pos,unfulfilled,returned,order,cash,before};
}
module.exports={revenueFixture};
