const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
async function guarded(client){
  assert.ok(['127.0.0.1','localhost'].includes(process.env.DB_HOST));
  assert.match(process.env.DB_NAME??'',/^ecobike_test_codex_[a-z0-9_]+$/);
  assert.equal((await client.query('SELECT current_database() AS name')).rows[0].name,process.env.DB_NAME);
}
async function createCatalogPrecisionFixture(pool){
  const client=await pool.connect();
  try{
    await guarded(client);await client.query('BEGIN');
    const suffix=randomUUID(),sku=`PROMO-EXACT-${suffix}`;
    const category=(await client.query('SELECT id FROM product_categories ORDER BY id LIMIT 1')).rows[0].id;
    const product=(await client.query("INSERT INTO products(sku,name,product_kind,category_id,list_price,status) VALUES($1,'Phụ kiện kiểm thử ưu đãi chính xác','ACCESSORY',$2,9999999999999999.99,'ACTIVE') RETURNING id",[sku,category])).rows[0].id;
    const ids=[],codes={};
    const cases=[
      ['fixed','FIXED','9999999999999999.99','9999999999999999.98','9999999999999999.99','ONLINE',true,false],
      ['percent','PERCENTAGE','12.50','0.00','9999999999999999.97','ALL',true,false],
      ['nullable','FIXED','0.01',null,null,'ONLINE',true,false],
      ['private','FIXED','1',null,null,'ONLINE',false,false],
      ['pos','FIXED','1',null,null,'POS',true,false],
      ['expired','FIXED','1',null,null,'ONLINE',true,true],
    ];
    for(const [kind,type,value,minimum,cap,channel,publicFlag,expired] of cases){
      codes[kind]=`${kind.toUpperCase()}-${suffix}`;
      const row=(await client.query(`INSERT INTO promotions(code,discount_type,discount_value,start_date,end_date,min_order,max_discount,channel_scope,stackable,status,scope_type,is_public)
        VALUES($1,$2,$3,now()-interval '2 days',CASE WHEN $8 THEN now()-interval '1 day' ELSE now()+interval '1 day' END,$4,$5,$6,false,'ACTIVE','SKU',$7) RETURNING id`,[codes[kind],type,value,minimum,cap,channel,publicFlag,expired])).rows[0];
      ids.push(row.id);await client.query('INSERT INTO promotion_products(promotion_id,product_id) VALUES($1,$2)',[row.id,product]);
    }
    await client.query('COMMIT');return {sku,product,ids,codes};
  }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
async function retireCatalogPrecisionFixture(pool,fixture){
  if(!fixture)return;const client=await pool.connect();
  try{await guarded(client);await client.query('BEGIN');await client.query("UPDATE promotions SET status='INACTIVE' WHERE id=ANY($1::bigint[])",[fixture.ids]);await client.query("UPDATE products SET status='INACTIVE' WHERE id=$1",[fixture.product]);await client.query('COMMIT');}
  catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
module.exports={createCatalogPrecisionFixture,retireCatalogPrecisionFixture};
