'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, scrypt: scryptCallback } = require('node:crypto');
const { baselineBody, targetUrl } = require('./init-neon-demo.cjs');
const {
  CORE_SYSTEM_SETTINGS,
  DEMO_ACCOUNTS_1B,
  DEMO_CATALOG_2A,
  PERMISSIONS,
  ROLES,
  ROLE_GRANTS,
  currentVietnamMonth,
  validateDemoDatasetSpec,
} = require('./demo-foundation-data.cjs');

const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function scryptAsync(password, salt) {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 32, SCRYPT_OPTIONS, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

async function hashScryptPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt);
  return [
    'scrypt',
    'v1',
    SCRYPT_OPTIONS.N,
    SCRYPT_OPTIONS.r,
    SCRYPT_OPTIONS.p,
    salt.toString('base64url'),
    key.toString('base64url'),
  ].join('$');
}

function generateTemporaryPassword() {
  const password = `Ec!${randomBytes(12).toString('base64url')}9aA`;
  if (
    password.length < 8 ||
    password.length > 64 ||
    !/[A-Z]/.test(password) ||
    !/[a-z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[^A-Za-z0-9]/.test(password) ||
    password === 'Demo@1234' ||
    password === 'Temp@1234'
  ) {
    throw new Error('GENERATED_PASSWORD_POLICY_FAILURE');
  }
  return password;
}

function parseBootstrapArgs(args) {
  if (args.length < 3 || args.length > 4 || !['--check', '--apply'].includes(args[0])) {
    throw new Error(
      'Usage: bootstrap-neon-demo.cjs --check|--apply PRIVATE_ENV EXPECTED_DATABASE [OUT_CREDS_FILE]',
    );
  }
  const apply = args[0] === '--apply';
  const privatePath = path.resolve(args[1]);
  if (!/\.env\.release\.private$/.test(privatePath)) {
    throw new Error('EXPECTED_PRIVATE_RELEASE_FILE');
  }
  const expectedDatabase = args[2];
  const credsPath = args[3]
    ? path.resolve(args[3])
    : path.resolve(path.dirname(privatePath), '.env.demo-credentials.private');

  if (apply && !/\.env\.demo-credentials\.private$/.test(credsPath)) {
    throw new Error('EXPECTED_PRIVATE_CREDENTIALS_FILE');
  }
  return { apply, privatePath, expectedDatabase, credsPath };
}

function formatCredentialsFile({ database, mode, generatedAt, expiresAtIso, credentials }) {
  const lines = [
    '# EcoBike Neon Demo Temporary Credentials (PRIVATE - GIT IGNORED)',
    `# Database: ${database}`,
    `# Bootstrap Mode: ${mode}`,
    `# Generated At (UTC): ${generatedAt}`,
    `# Temporary Password Expires At (UTC): ${expiresAtIso}`,
    '# Policy: All accounts start with must_change_password=true and must change password on first login.',
    '# NEVER commit this file or copy passwords to GitHub, chat, audit logs, or reports.',
    '',
  ];
  for (const item of credentials) {
    lines.push(`[${item.roleCode}]`);
    lines.push(`USERNAME=${item.username}`);
    lines.push(`EMAIL=${item.email}`);
    lines.push(`ROLE=${item.roleCode}`);
    lines.push(`TEMP_PASSWORD=${item.password}`);
    lines.push(`NOTE=${item.note}`);
    lines.push('');
  }
  return lines.join('\n');
}

async function ensureBootstrapTargetClean(client, expectedDatabase, expectedTableNames) {
  const target = (await client.query('SELECT current_database() AS name')).rows[0]?.name;
  if (target !== expectedDatabase || target === 'ecobike_db') {
    throw new Error('DATABASE_IDENTITY_MISMATCH');
  }

  const tables = (
    await client.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
    )
  ).rows.map((r) => r.tablename);
  if (JSON.stringify(tables) !== JSON.stringify(expectedTableNames)) {
    throw new Error('BASELINE_TABLE_SET_MISMATCH');
  }

  const emptyChecks = await client.query(`
    SELECT
      (SELECT count(*)::int FROM public.roles) AS roles,
      (SELECT count(*)::int FROM public.permissions) AS permissions,
      (SELECT count(*)::int FROM public.system_settings) AS system_settings,
      (SELECT count(*)::int FROM public.users) AS users,
      (SELECT count(*)::int FROM public.employees) AS employees,
      (SELECT count(*)::int FROM public.customers) AS customers,
      (SELECT count(*)::int FROM public.products) AS products,
      (SELECT count(*)::int FROM public.suppliers) AS suppliers,
      (SELECT count(*)::int FROM public.promotions) AS promotions,
      (SELECT count(*)::int FROM public.orders) AS orders
  `);
  const counts = emptyChecks.rows[0];
  const nonZero = Object.entries(counts).filter(([, value]) => Number(value) !== 0);
  if (nonZero.length > 0) {
    throw new Error('DEMO_BOOTSTRAP_TARGET_NOT_EMPTY');
  }
  return { database: target, counts };
}

async function applyBootstrapInTransaction(client, { budgetMonth, accountsWithHashes }) {
  // 1. Insert roles & inheritance
  const roleIds = new Map();
  for (const role of ROLES) {
    const row = (
      await client.query(
        'INSERT INTO public.roles(code, name, is_abstract) VALUES ($1, $2, $3) RETURNING id::text AS id',
        [role.code, role.name, role.isAbstract],
      )
    ).rows[0];
    roleIds.set(role.code, row.id);
  }

  const abstractRoleId = roleIds.get('ACCOUNT_USER');
  for (const role of ROLES) {
    if (!role.isAbstract) {
      await client.query(
        'INSERT INTO public.role_inheritance(role_id, parent_role_id) VALUES ($1, $2)',
        [roleIds.get(role.code), abstractRoleId],
      );
    }
  }

  // 2. Insert permissions & grants
  const permIds = new Map();
  for (const [code, mod, action] of PERMISSIONS) {
    const row = (
      await client.query(
        'INSERT INTO public.permissions(code, module, action) VALUES ($1, $2, $3) RETURNING id::text AS id',
        [code, mod, action],
      )
    ).rows[0];
    permIds.set(code, row.id);
  }

  for (const [roleCode, codes] of Object.entries(ROLE_GRANTS)) {
    const rId = roleIds.get(roleCode);
    for (const permCode of codes) {
      await client.query(
        'INSERT INTO public.role_permissions(role_id, permission_id) VALUES ($1, $2)',
        [rId, permIds.get(permCode)],
      );
    }
  }

  // 3. Insert system_settings + current month PO budget
  for (const [key, value] of CORE_SYSTEM_SETTINGS) {
    await client.query(
      'INSERT INTO public.system_settings(setting_key, setting_value) VALUES ($1, $2)',
      [key, value],
    );
  }
  await client.query(
    'INSERT INTO public.system_settings(setting_key, setting_value) VALUES ($1, $2)',
    [`PO_MONTHLY_BUDGET:${budgetMonth}`, DEMO_CATALOG_2A.defaultMonthlyPoBudgetVnd],
  );

  // 4. Insert Option 1B accounts (distinct high-entropy temp passwords, must_change_password=true)
  const tempHoursRow = (
    await client.query(
      "SELECT setting_value FROM public.system_settings WHERE setting_key = 'TEMP_PASSWORD_HOURS'",
    )
  ).rows[0];
  const tempHours = Number(tempHoursRow?.setting_value);
  if (!Number.isSafeInteger(tempHours) || tempHours < 1 || tempHours > 8760) {
    throw new Error('INVALID_TEMP_PASSWORD_HOURS');
  }

  const userIds = new Map();
  let tempExpiresAt = null;
  for (const item of accountsWithHashes) {
    const userRow = (
      await client.query(
        `INSERT INTO public.users(
           username, email, role_id, status, verified_at, password_hash,
           must_change_password, temporary_password_expires_at, email_verified_at
         )
         VALUES ($1, $2, $3, 'ACTIVE', NULL, $4, true, clock_timestamp() + ($5::int * interval '1 hour'), NULL)
         RETURNING id::text AS id, temporary_password_expires_at AS "expiresAt"`,
        [item.username, item.email, roleIds.get(item.roleCode), item.passwordHash, tempHours],
      )
    ).rows[0];
    userIds.set(item.roleCode, userRow.id);
    tempExpiresAt = userRow.expiresAt;

    if (item.kind === 'STAFF') {
      await client.query(
        `INSERT INTO public.employees(user_id, employee_code, department, status)
         VALUES ($1, $2, $3, 'ACTIVE')`,
        [userRow.id, item.employeeCode, item.department],
      );
    } else if (item.kind === 'CUSTOMER') {
      await client.query(
        `INSERT INTO public.customers(user_id, full_name, phone, email, verified_contact_at, phone_verified_at, email_verified_at)
         VALUES ($1, $2, $3, $4, NULL, NULL, NULL)`,
        [userRow.id, item.fullName, item.phone, item.email],
      );
    }
  }

  const adminUserId = userIds.get('ADMIN');
  const ownerUserId = userIds.get('OWNER');
  const warehouseUserId = userIds.get('WAREHOUSE_STAFF');
  if (!adminUserId || !ownerUserId || !warehouseUserId) {
    throw new Error('MISSING_BOOTSTRAP_ACTOR');
  }

  // 5. Insert Option 2A minimal [DEMO] catalog & balanced OPENING stock
  const vehicleTypeIds = new Map();
  for (const vt of DEMO_CATALOG_2A.vehicleTypes) {
    const row = (
      await client.query(
        'INSERT INTO public.vehicle_types(code, name) VALUES ($1, $2) RETURNING id::text AS id',
        [vt.code, vt.name],
      )
    ).rows[0];
    vehicleTypeIds.set(vt.code, row.id);
  }

  const categoryIds = new Map();
  for (const name of DEMO_CATALOG_2A.rootCategories) {
    const row = (
      await client.query(
        'INSERT INTO public.product_categories(name, parent_id) VALUES ($1, NULL) RETURNING id::text AS id',
        [name],
      )
    ).rows[0];
    categoryIds.set(name, row.id);
  }
  for (const cat of DEMO_CATALOG_2A.childCategories) {
    const row = (
      await client.query(
        'INSERT INTO public.product_categories(name, parent_id) VALUES ($1, $2) RETURNING id::text AS id',
        [cat.name, categoryIds.get(cat.parentName)],
      )
    ).rows[0];
    categoryIds.set(cat.name, row.id);
  }

  const brandIds = new Map();
  for (const brand of DEMO_CATALOG_2A.brands) {
    const row = (
      await client.query(
        'INSERT INTO public.brands(name, status) VALUES ($1, $2) RETURNING id::text AS id',
        [brand.name, brand.status],
      )
    ).rows[0];
    brandIds.set(brand.name, row.id);
  }

  const wp = DEMO_CATALOG_2A.warrantyPolicy;
  await client.query(
    `INSERT INTO public.warranty_policies(
       version_code, vehicle_months, battery_months, motor_months, terms, maintenance_schedule, effective_at, approved_by
     ) VALUES ($1, $2, $3, $4, $5, $6, now(), $7)`,
    [
      wp.versionCode,
      wp.vehicleMonths,
      wp.batteryMonths,
      wp.motorMonths,
      wp.terms,
      wp.maintenanceSchedule,
      ownerUserId,
    ],
  );

  for (const prod of DEMO_CATALOG_2A.products) {
    const prodRow = (
      await client.query(
        `INSERT INTO public.products(
           sku, name, product_kind, category_id, brand_id, vehicle_type_id,
           list_price, cost_price_reference, warranty_months, battery_warranty_months,
           warranty_policy_version, status, description, color
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'ACTIVE', $12, $13)
         RETURNING id::text AS id`,
        [
          prod.sku,
          prod.name,
          prod.productKind,
          categoryIds.get(prod.categoryName),
          brandIds.get(prod.brandName),
          prod.vehicleTypeCode ? vehicleTypeIds.get(prod.vehicleTypeCode) : null,
          prod.listPrice,
          prod.costPriceReference,
          prod.warrantyMonths,
          prod.batteryWarrantyMonths,
          prod.warrantyPolicyVersion,
          prod.description,
          prod.color,
        ],
      )
    ).rows[0];
    const productId = prodRow.id;

    if (prod.bicycleSpecs) {
      await client.query(
        `INSERT INTO public.bicycle_specs(product_id, frame_material, gear_count, brake_type, frame_size, wheel_size_in)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          productId,
          prod.bicycleSpecs.frameMaterial,
          prod.bicycleSpecs.gearCount,
          prod.bicycleSpecs.brakeType,
          prod.bicycleSpecs.frameSize,
          prod.bicycleSpecs.wheelSizeIn,
        ],
      );
    }
    if (prod.electricSpecs) {
      await client.query(
        `INSERT INTO public.electric_specs(
           product_id, battery_type, voltage, capacity, motor_power, range_km, requires_plate, motor_warranty_months
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          productId,
          prod.electricSpecs.batteryType,
          prod.electricSpecs.voltage,
          prod.electricSpecs.capacity,
          prod.electricSpecs.motorPower,
          prod.electricSpecs.rangeKm,
          prod.electricSpecs.requiresPlate,
          prod.electricSpecs.motorWarrantyMonths,
        ],
      );
    }

    await client.query(
      `INSERT INTO public.inventories(
         product_id, quantity_on_hand, reserved_quantity, quarantine_quantity, min_quantity, version, average_unit_cost
       ) VALUES ($1, $2, 0, 0, $3, 1, $4)`,
      [productId, prod.openingQty, prod.minQuantity, prod.costPriceReference],
    );

    if (prod.productKind === 'VEHICLE') {
      for (const unit of prod.units) {
        const unitRow = (
          await client.query(
            `INSERT INTO public.vehicle_units(
               product_id, frame_number, motor_number, battery_serial, status, actual_cost, reserved_order_id
             ) VALUES ($1, $2, $3, $4, 'AVAILABLE', $5, NULL)
             RETURNING id::text AS id`,
            [
              productId,
              unit.frameNumber,
              unit.motorNumber,
              unit.batterySerial,
              prod.costPriceReference,
            ],
          )
        ).rows[0];
        await client.query(
          `INSERT INTO public.stock_movements(
             product_id, vehicle_unit_id, movement_type, signed_qty, unit_cost,
             source_type, source_id, operation_key, actor_id, occurred_at
           ) VALUES ($1, $2, 'OPENING', 1, $3, 'DEMO_BOOTSTRAP', $1, $4, $5, now())`,
          [
            productId,
            unitRow.id,
            prod.costPriceReference,
            `demo-bootstrap-unit-${unit.frameNumber}`,
            warehouseUserId,
          ],
        );
      }
    } else {
      await client.query(
        `INSERT INTO public.stock_movements(
           product_id, vehicle_unit_id, movement_type, signed_qty, unit_cost,
           source_type, source_id, operation_key, actor_id, occurred_at
         ) VALUES ($1, NULL, 'OPENING', $2, $3, 'DEMO_BOOTSTRAP', $1, $4, $5, now())`,
        [
          productId,
          prod.openingQty,
          prod.costPriceReference,
          `demo-bootstrap-sku-${prod.sku}`,
          warehouseUserId,
        ],
      );
    }
  }

  for (const supplier of DEMO_CATALOG_2A.suppliers) {
    await client.query(
      'INSERT INTO public.suppliers(code, name, status) VALUES ($1, $2, $3)',
      [supplier.code, supplier.name, supplier.status],
    );
  }
  for (const carrier of DEMO_CATALOG_2A.carriers) {
    await client.query(
      'INSERT INTO public.carriers(name, status) VALUES ($1, $2)',
      [carrier.name, carrier.status],
    );
  }
  for (const promo of DEMO_CATALOG_2A.promotions) {
    await client.query(
      `INSERT INTO public.promotions(
         code, discount_type, discount_value, start_date, end_date, min_order,
         channel_scope, max_uses, stackable, status, scope_type, is_public, max_discount, version
       ) VALUES ($1, $2, $3, now() - interval '1 hour', now() + interval '60 days', $4, $5, $6, $7, $8, $9, $10, $11, 1)`,
      [
        promo.code,
        promo.discountType,
        promo.discountValue,
        promo.minOrder,
        promo.channelScope,
        promo.maxUses,
        promo.stackable,
        promo.status,
        promo.scopeType,
        promo.isPublic,
        promo.maxDiscount,
      ],
    );
  }

  // Verify ledger & serial balance on every product inside the same transaction
  const imbalance = await client.query(`
    SELECT p.sku
    FROM public.products p
    JOIN public.inventories i ON i.product_id = p.id
    LEFT JOIN (
      SELECT product_id, COALESCE(SUM(signed_qty::bigint), 0) AS balance
      FROM public.stock_movements
      GROUP BY product_id
    ) m ON m.product_id = p.id
    WHERE COALESCE(m.balance, 0) <> i.quantity_on_hand
       OR (p.product_kind = 'VEHICLE' AND (
         SELECT count(*)::int FROM public.vehicle_units v WHERE v.product_id = p.id AND v.status = 'AVAILABLE'
       ) <> i.quantity_on_hand)
  `);
  if (imbalance.rowCount > 0) {
    throw new Error('OPENING_LEDGER_BALANCE_MISMATCH');
  }

  // Honest non-secret bootstrap audit entry (never fabricates UC60 approvals or passwords)
  await client.query(
    `INSERT INTO public.audit_logs(user_id, action, entity, entity_id, after_json)
     VALUES ($1, 'DEMO_BOOTSTRAP_INITIALIZED', 'system_settings', NULL, $2::jsonb)`,
    [
      adminUserId,
      JSON.stringify({
        mode: '1B+2A',
        budgetMonth,
        accounts: accountsWithHashes.map((a) => ({ username: a.username, role: a.roleCode })),
        skus: DEMO_CATALOG_2A.products.map((p) => p.sku),
        warrantyPolicy: wp.versionCode,
      }),
    ],
  );

  return {
    expiresAtIso: new Date(tempExpiresAt).toISOString(),
    budgetMonth,
    rolesInserted: ROLES.length,
    permissionsInserted: PERMISSIONS.length,
    settingsInserted: CORE_SYSTEM_SETTINGS.length + 1,
    accountsInserted: accountsWithHashes.length,
    productsInserted: DEMO_CATALOG_2A.products.length,
    suppliersInserted: DEMO_CATALOG_2A.suppliers.length,
    carriersInserted: DEMO_CATALOG_2A.carriers.length,
    promotionsInserted: DEMO_CATALOG_2A.promotions.length,
  };
}

async function runBootstrap(rawArgs) {
  const { apply, privatePath, expectedDatabase, credsPath } = parseBootstrapArgs(rawArgs);
  const specSummary = validateDemoDatasetSpec();
  const env = require('dotenv').parse(fs.readFileSync(privatePath, 'utf8'));
  const connectionString = targetUrl(env.DEMO_DATABASE_URL, expectedDatabase);
  const schemaPath = path.resolve(__dirname, '../database/migrations/001_schema.sql');
  const baseline = baselineBody(fs.readFileSync(schemaPath, 'utf8'));

  const accountsWithSecrets = apply
    ? await Promise.all(
        DEMO_ACCOUNTS_1B.map(async (acc) => {
          const password = generateTemporaryPassword();
          const passwordHash = await hashScryptPassword(password);
          return { ...acc, password, passwordHash };
        }),
      )
    : [];

  const { Client } = require('pg');
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 30000,
    query_timeout: 60000,
  });

  let wroteFile = false;
  try {
    await client.connect();
    await client.query(apply ? 'BEGIN' : 'BEGIN READ ONLY');
    await client.query("SET LOCAL lock_timeout = '5s'");
    if (apply) {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('ecobike:neon-demo-bootstrap-1b-2a'))");
    }

    await ensureBootstrapTargetClean(client, expectedDatabase, baseline.names);
    const budgetMonth = currentVietnamMonth();

    if (!apply) {
      await client.query('ROLLBACK');
      return {
        provider: 'Neon',
        database: expectedDatabase,
        mode: 'READ_ONLY_BOOTSTRAP_CHECK',
        bootstrapOption: '1B+2A',
        emptyTargetReady: true,
        budgetMonth,
        ...specSummary,
        plannedUsernames: DEMO_ACCOUNTS_1B.map((a) => ({ username: a.username, role: a.roleCode })),
        plannedSkus: DEMO_CATALOG_2A.products.map((p) => p.sku),
      };
    }

    const applied = await applyBootstrapInTransaction(client, {
      budgetMonth,
      accountsWithHashes: accountsWithSecrets,
    });

    const formatted = formatCredentialsFile({
      database: expectedDatabase,
      mode: '1B+2A',
      generatedAt: new Date().toISOString(),
      expiresAtIso: applied.expiresAtIso,
      credentials: accountsWithSecrets,
    });

    fs.mkdirSync(path.dirname(credsPath), { recursive: true });
    if (fs.existsSync(credsPath)) {
      throw new Error('CREDENTIALS_FILE_ALREADY_EXISTS');
    }
    fs.writeFileSync(credsPath, formatted, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    wroteFile = true;

    await client.query('COMMIT');
    return {
      provider: 'Neon',
      database: expectedDatabase,
      mode: 'APPLIED_1B_2A',
      sslMode: 'verify-full',
      credentialsWritten: true,
      credentialsBasename: path.basename(credsPath),
      ...applied,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (wroteFile && fs.existsSync(credsPath)) {
      fs.unlinkSync(credsPath);
    }
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

if (require.main === module) {
  runBootstrap(process.argv.slice(2))
    .then((summary) => {
      console.log(JSON.stringify(summary));
    })
    .catch((error) => {
      const safe =
        error && /^[A-Z0-9_]+$/.test(error.message || '')
          ? error.message
          : 'DEMO_BOOTSTRAP_FAILED';
      const code =
        error && typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)
          ? error.code
          : undefined;
      console.error(JSON.stringify({ success: false, reason: safe, code }));
      process.exitCode = 1;
    });
}

module.exports = {
  applyBootstrapInTransaction,
  formatCredentialsFile,
  generateTemporaryPassword,
  hashScryptPassword,
  parseBootstrapArgs,
  runBootstrap,
};
