'use strict';

// Narrow, explicitly approved additional DEMO opening. Never normal UC26/UC55
// authority, never an HTTP endpoint, never a reseed or an inventory repair.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { targetUrl, baselineBody } = require('./init-neon-demo.cjs');
const ROOT = path.resolve(__dirname, '..');
const BATCH = 'ecobike-demo-catalogue-20261222-v1';
const ACTION = 'DEMO_CATALOG_BOOTSTRAPPED';
const APPROVED = {
  XD001: ['14450000.00','10000000.00',3], XD002: ['12790000.00','9000000.00',3],
  XD003: ['16000000.00','12000000.00',3], XD004: ['12790000.00','9000000.00',3],
  XE001: ['22000000.00','17000000.00',3], XE002: ['36900000.00','28000000.00',3],
  XE003: ['29900000.00','23000000.00',3], XE004: ['35000000.00','27000000.00',3],
  PK001: ['390000.00','250000.00',20], PK002: ['120000.00','70000.00',20],
  PK003: ['250000.00','150000.00',20], PK004: ['180000.00','100000.00',20],
};
const hash = x => createHash('sha256').update(x).digest('hex');
function fail(code) { throw new Error(code); }
function canonicalData() { return JSON.parse(fs.readFileSync(path.join(__dirname,'data/catalogue-12-demo.json'),'utf8')); }
function validateDataset(data) {
  if (data.batchKey !== BATCH || data.userDecisionDate !== '2026-12-22' ||
      data.userApprovedPriceStockCost !== true || data.userApprovedAdditionalBootstrap !== true ||
      data.warrantyPolicy !== 'DEMO-V1' || JSON.stringify(data.policyExpected) !==
      JSON.stringify({vehicleMonths:12,batteryMonths:6,motorMonths:12}) || data.products?.length !== 12) fail('UNAPPROVED_DATASET');
  const skus = new Set(), paths = new Set();
  for (const p of data.products) {
    if (!APPROVED[p.sku] || skus.has(p.sku) ||
        JSON.stringify([p.listPrice,p.unitCost,p.openingQty]) !== JSON.stringify(APPROVED[p.sku])) fail('UNAPPROVED_PRICE_STOCK_COST');
    skus.add(p.sku);
    const kind = p.sku.startsWith('PK') ? 'ACCESSORY' : 'VEHICLE';
    const type = kind === 'ACCESSORY' ? null : p.sku.startsWith('XD') ? 'BICYCLE' : 'E_MOTORBIKE';
    if (p.productKind !== kind || p.vehicleType !== type || !p.name.startsWith('[DEMO] ') ||
        !p.description.startsWith('[DEMO] ') || !p.brand || !p.category || !p.color ||
        (type === 'BICYCLE') !== !!p.bicycleSpecs || (type === 'E_MOTORBIKE') !== !!p.electricSpecs ||
        p.media?.sku !== p.sku || !p.media.images?.length || p.media.images.filter(i => i.isPrimary).length !== 1) fail('INVALID_PRODUCT');
    for (const image of p.media.images) {
      const pattern = new RegExp(`^/assets/products/${p.sku.toLowerCase()}/[a-z0-9-]+\\.(jpg|png)$`);
      if (!pattern.test(image.path) || paths.has(image.path) || !image.alt || image.alt.length > 255 ||
          !/^[a-f0-9]{64}$/.test(image.sha256) || image.width < 500 || image.height < 500) fail('INVALID_IMAGE_REFERENCE');
      paths.add(image.path);
      const bytes = fs.readFileSync(path.join(ROOT,'frontend/public',image.path));
      if (hash(bytes) !== image.sha256 || bytes.length !== image.bytes) fail('IMAGE_CONTENT_MISMATCH');
      if (!(bytes[0] === 0xff && bytes[1] === 0xd8) && !bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) fail('INVALID_IMAGE_FORMAT');
    }
  }
  if (paths.size !== 24) fail('UNEXPECTED_IMAGE_COUNT');
  return hash(JSON.stringify(data));
}

function assertTarget(config, expected) {
  if (expected === 'neondb' && config.connectionString) return targetUrl(config.connectionString, expected);
  if (!['localhost','127.0.0.1'].includes(config.host) || !/^ecobike_test_codex_[a-z0-9_]+$/.test(expected) || config.database !== expected || config.connectionString) fail('UNSAFE_CATALOGUE_TARGET');
  return null;
}
async function guard(client, expected) {
  if ((await client.query('SELECT current_database() AS name')).rows[0].name !== expected || expected === 'ecobike_db') fail('DATABASE_IDENTITY_MISMATCH');
  const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows.map(r=>r.tablename);
  const original = baselineBody(fs.readFileSync(path.join(ROOT,'database/migrations/001_schema.sql'),'utf8')).names;
  if (JSON.stringify(tables) !== JSON.stringify(original)) fail('BASELINE_TABLE_SET_MISMATCH');
}
function testNamespace(config, expected, namespace) {
  if (!namespace) return '';
  assertTarget(config,expected);
  if (!expected.startsWith('ecobike_test_codex_') || !/^[a-z0-9]{6,16}$/.test(namespace)) fail('UNSAFE_TEST_NAMESPACE');
  return namespace + '_';
}
async function applyOnClient(client, config, expected, data, options = {}) {
  assertTarget(config, expected);
  const digest = validateDataset(data);
  const prefix = testNamespace(config, expected, options.testNamespace);
  const batchKey = prefix + data.batchKey;
  await guard(client,expected); // Must precede EVERY fixture or cloud write.
  if (!options.check) await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['ecobike:'+batchKey]);
  const proof = await client.query(`SELECT user_id,entity_id,before_json,after_json FROM audit_logs
    WHERE action=$1 AND entity='products' AND after_json::jsonb->>'batchKey'=$2 ORDER BY audit_logs.id`,[ACTION,batchKey]);
  if (proof.rows.length) {
    const row = proof.rows[0], p = row.after_json;
    const result = p?.result;
    if (proof.rows.length !== 1 || row.user_id !== null || row.entity_id !== null || row.before_json !== null ||
        p?.datasetSha256 !== digest || p?.authority !== 'USER_APPROVED_DEMO_BOOTSTRAP' ||
        p?.decisionDate !== data.userDecisionDate || !Array.isArray(result?.products) || result.products.length !== 12 ||
        result.batchKey !== batchKey || result.datasetSha256 !== digest || result.images !== 24 || result.vehicleUnits !== 24 || result.accessoryUnits !== 80 ||
        result.products.some((r,i)=>r.sku !== prefix+data.products[i].sku || !/^[1-9][0-9]*$/.test(r.id)) ||
        new Set(result.products.map(r=>r.id)).size !== 12) fail('INVALID_OR_CHANGED_BOOTSTRAP_PROOF');
    // A replay returns the ORIGINAL opening result; never resets later stock,
    // images, prices, reservations, deliveries or history back to opening values.
    return {...result,replayed:true};
  }
  const collisions = await client.query('SELECT id FROM products WHERE sku=ANY($1::text[])',[data.products.map(p=>prefix+p.sku)]);
  if (collisions.rowCount) fail('SKU_ALREADY_EXISTS_WITHOUT_ORIGINAL_BATCH');
  const policy = (await client.query(`SELECT vehicle_months,battery_months,motor_months,
    approved_by IS NOT NULL AS approved,effective_at<=clock_timestamp() AS due
    FROM warranty_policies WHERE version_code=$1 ${options.check?'':'FOR SHARE'}`,[prefix+data.warrantyPolicy])).rows;
  if (policy.length !== 1 || !policy[0].approved || !policy[0].due || policy[0].vehicle_months !== 12 ||
      policy[0].battery_months !== 6 || policy[0].motor_months !== 12) fail('EXISTING_DEMO_POLICY_MISMATCH');
  if (options.check) return {ready:true,products:12,images:24,vehicleUnits:24,accessoryUnits:80,replayed:false};
  // Serialize creation of shared reference labels; do not change existing ones.
  await client.query("SELECT pg_advisory_xact_lock(hashtext('ecobike:demo-catalogue-reference-labels'))");
  const brandIds = new Map(), categoryIds = new Map(), typeIds = new Map();
  for (const p of data.products) {
    if (!brandIds.has(p.brand)) {
      let rows = (await client.query('SELECT id::text,status FROM brands WHERE name=$1',[p.brand])).rows;
      if (!rows.length) rows = (await client.query("INSERT INTO brands(name,status) VALUES ($1,'ACTIVE') RETURNING id::text,status",[p.brand])).rows;
      if (rows.length !== 1 || rows[0].status !== 'ACTIVE') fail('REFERENCE_BRAND_NOT_ACTIVE');
      brandIds.set(p.brand,rows[0].id);
    }
    if (!categoryIds.has(p.category)) {
      let rows = (await client.query('SELECT id::text FROM product_categories WHERE name=$1 AND parent_id IS NULL',[p.category])).rows;
      if (!rows.length) rows = (await client.query('INSERT INTO product_categories(name,parent_id) VALUES ($1,NULL) RETURNING id::text',[p.category])).rows;
      if (rows.length !== 1) fail('AMBIGUOUS_CATEGORY');
      categoryIds.set(p.category,rows[0].id);
    }
    if (p.vehicleType && !typeIds.has(p.vehicleType)) {
      const rows = (await client.query('SELECT id::text FROM vehicle_types WHERE code=$1',[p.vehicleType])).rows;
      if (rows.length !== 1) fail('MISSING_EXISTING_VEHICLE_TYPE');
      typeIds.set(p.vehicleType,rows[0].id);
    }
  }
  const result = {batchKey,datasetSha256:digest,products:[],images:24,vehicleUnits:24,accessoryUnits:80};
  for (const p of data.products) {
    const sku = prefix+p.sku;
    const id = (await client.query(`INSERT INTO products(sku,name,product_kind,category_id,brand_id,vehicle_type_id,
      list_price,cost_price_reference,warranty_months,battery_warranty_months,warranty_policy_version,status,description,color)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,12,$9,$10,'ACTIVE',$11,$12) RETURNING id::text`,
    [sku,p.name,p.productKind,categoryIds.get(p.category),brandIds.get(p.brand),typeIds.get(p.vehicleType)||null,
      p.listPrice,p.unitCost,p.electricSpecs?6:null,prefix+data.warrantyPolicy,p.description,p.color])).rows[0].id;
    result.products.push({sku,id});
    if (p.bicycleSpecs) {
      const s = p.bicycleSpecs;
      await client.query(`INSERT INTO bicycle_specs(product_id,frame_material,gear_count,brake_type,frame_size,wheel_size_in)
        VALUES ($1,$2,$3,$4,$5,$6)`,[id,s.frameMaterial,s.gearCount,s.brakeType,s.frameSize,s.wheelSizeIn]);
    }
    if (p.electricSpecs) {
      const s = p.electricSpecs;
      await client.query(`INSERT INTO electric_specs(product_id,battery_type,voltage,capacity,motor_power,range_km,requires_plate,motor_warranty_months)
        VALUES ($1,$2,$3,$4,$5,$6,$7,12)`,[id,s.batteryType,s.voltage,s.capacity,s.motorPower,s.rangeKm,s.requiresPlate]);
    }
    for (const [i,image] of p.media.images.entries()) await client.query(`INSERT INTO product_images(product_id,image_url,storage_key,alt_text,is_primary,sort_order)
      VALUES ($1,$2,$3,$4,$5,$6)`,[id,image.path,`demo-catalog:${batchKey}:${image.sha256}`,image.alt,image.isPrimary,i+1]);
    await client.query(`INSERT INTO inventories(product_id,quantity_on_hand,reserved_quantity,quarantine_quantity,min_quantity,version,average_unit_cost)
      VALUES ($1,$2,0,0,1,1,$3)`,[id,p.openingQty,p.unitCost]);
    for (let i=1;i<=(p.productKind==='VEHICLE'?p.openingQty:1);i++) {
      let unitId = null;
      if (p.productKind==='VEHICLE') {
        const serial = `DEMO-${prefix}CAT26-${p.sku}-${String(i).padStart(3,'0')}`;
        unitId = (await client.query(`INSERT INTO vehicle_units(product_id,frame_number,motor_number,battery_serial,status,actual_cost)
          VALUES ($1,$2,$3,$4,'AVAILABLE',$5) RETURNING id::text`,[id,serial,p.electricSpecs?serial+'-M':null,p.electricSpecs?serial+'-B':null,p.unitCost])).rows[0].id;
      }
      await client.query(`INSERT INTO stock_movements(product_id,vehicle_unit_id,movement_type,signed_qty,unit_cost,source_type,source_id,operation_key,actor_id)
        VALUES ($1,$2,'OPENING',$3,$4,'DEMO_CATALOG_BOOTSTRAP',$1,$5,NULL)`,[id,unitId,unitId?1:p.openingQty,p.unitCost,`${batchKey}:${p.sku}:${i}`]);
    }
  }
  const ids = result.products.map(p=>p.id);
  const balance = await client.query(`SELECT p.id FROM products p JOIN inventories i ON i.product_id=p.id WHERE p.id=ANY($1::bigint[])
    AND (i.quantity_on_hand<>(SELECT sum(m.signed_qty) FROM stock_movements m WHERE m.product_id=p.id)
      OR (p.product_kind='VEHICLE' AND i.quantity_on_hand<>(SELECT count(*) FROM vehicle_units u WHERE u.product_id=p.id AND u.status='AVAILABLE'))
      OR (SELECT sum(m.signed_qty*m.unit_cost) FROM stock_movements m WHERE m.product_id=p.id)<>i.quantity_on_hand*i.average_unit_cost)`,[ids]);
  if (balance.rowCount) fail('OPENING_LEDGER_BALANCE_MISMATCH');
  await client.query(`INSERT INTO audit_logs(user_id,action,entity,entity_id,before_json,after_json)
    VALUES (NULL,$1,'products',NULL,NULL,$2::json)`,[ACTION,JSON.stringify({batchKey,datasetSha256:digest,
      authority:'USER_APPROVED_DEMO_BOOTSTRAP',decisionDate:data.userDecisionDate,
      note:'Technical bootstrap only; no UC26/UC55 decision, receiving, QC, supplier obligation, payment or customer warranty activation.',result})]);
  return {...result,replayed:false};
}

async function run(config, expected, data, options = {}) {
  const secureUrl = assertTarget(config,expected);
  validateDataset(data);
  const {Client} = require('pg');
  const c = new Client(secureUrl?{connectionString:secureUrl,connectionTimeoutMillis:15000,query_timeout:60000}:config);
  try {
    await c.connect();
    await c.query(options.check?'BEGIN READ ONLY':'BEGIN');
    await c.query("SET LOCAL lock_timeout='15s'");
    const result = await applyOnClient(c,config,expected,data,options);
    await c.query(options.check?'ROLLBACK':'COMMIT');
    return result;
  } catch (e) { await c.query('ROLLBACK').catch(()=>{}); throw e; }
  finally { await c.end(); }
}
async function main(args) {
  if (args.length!==4 || !['--check','--apply'].includes(args[0]) || !/\.env\.release\.private$/.test(args[1]) ||
      args[2]!=='neondb' || args[3]!=='--approved-demo-20261222') fail('EXPECTED_APPROVED_DEMO_ARGUMENTS');
  const env = require('dotenv').parse(fs.readFileSync(path.resolve(args[1]),'utf8'));
  const result = await run({connectionString:env.DEMO_DATABASE_URL},args[2],canonicalData(),{check:args[0]==='--check'});
  console.log(JSON.stringify({database:args[2],mode:args[0],...result}));
}
module.exports = {canonicalData,validateDataset,assertTarget,guard,applyOnClient,run,BATCH,ACTION};
if (require.main===module) main(process.argv.slice(2)).catch(e=>{
  console.error(JSON.stringify({success:false,reason:/^[A-Z_]+$/.test(e.message||'')?e.message:'CATALOGUE_IMPORT_FAILED',code:/^[A-Z0-9_]+$/.test(e.code||'')?e.code:undefined}));process.exitCode=1;
});
