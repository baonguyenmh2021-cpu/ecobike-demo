'use strict';

const ROLES = [
  { code: 'ACCOUNT_USER', name: 'ACCOUNT_USER', isAbstract: true },
  { code: 'CUSTOMER', name: 'CUSTOMER', isAbstract: false },
  { code: 'SALES_STAFF', name: 'SALES_STAFF', isAbstract: false },
  { code: 'WAREHOUSE_STAFF', name: 'WAREHOUSE_STAFF', isAbstract: false },
  { code: 'TECHNICIAN', name: 'TECHNICIAN', isAbstract: false },
  { code: 'ACCOUNTANT', name: 'ACCOUNTANT', isAbstract: false },
  { code: 'MANAGER', name: 'MANAGER', isAbstract: false },
  { code: 'OWNER', name: 'OWNER', isAbstract: false },
  { code: 'ADMIN', name: 'ADMIN', isAbstract: false },
];

const PERMISSIONS = [
  ['UC01', 'auth', 'POST'],
  ['UC02', 'auth', 'POST'],
  ['UC03', 'auth', 'POST'],
  ['UC04', 'products', 'GET'],
  ['UC05', 'products', 'GET'],
  ['UC06', 'auth', 'POST'],
  ['UC07', 'auth', 'POST'],
  ['UC08', 'auth', 'POST'],
  ['UC09', 'customers', 'PATCH'],
  ['UC10', 'carts', 'POST'],
  ['UC11', 'orders', 'POST'],
  ['UC12', 'payments', 'POST'],
  ['UC13', 'orders', 'GET'],
  ['UC14', 'orders', 'POST'],
  ['UC15', 'returns', 'POST'],
  ['UC16', 'orders', 'GET'],
  ['UC17', 'warranties', 'POST'],
  ['UC18', 'warranties', 'GET'],
  ['UC19', 'feedback', 'POST'],
  ['UC20', 'orders', 'PATCH'],
  ['UC21', 'orders', 'POST'],
  ['UC22', 'invoices', 'POST'],
  ['UC23', 'promotions', 'POST'],
  ['UC24', 'customers', 'PATCH'],
  ['UC25', 'returns', 'POST'],
  ['UC26', 'products', 'POST'],
  ['UC27', 'goods-receipts', 'POST'],
  ['UC28', 'inventory', 'POST'],
  ['UC29', 'inventory', 'GET'],
  ['UC30', 'stock-counts', 'POST'],
  ['UC31', 'procurement', 'POST'],
  ['UC32', 'shipping', 'PATCH'],
  ['UC33', 'warranties', 'POST'],
  ['UC34', 'warranties', 'PATCH'],
  ['UC35', 'repairs', 'PATCH'],
  ['UC36', 'repairs', 'POST'],
  ['UC37', 'repairs', 'POST'],
  ['UC38', 'invoices', 'GET'],
  ['UC39', 'reconciliation', 'POST'],
  ['UC40', 'debts', 'GET'],
  ['UC41', 'debts', 'POST'],
  ['UC42', 'payments', 'POST'],
  ['UC43', 'cash', 'POST'],
  ['UC44', 'reporting', 'GET'],
  ['UC45', 'reporting', 'GET'],
  ['UC46', 'employees', 'PATCH'],
  ['UC47', 'suppliers', 'POST'],
  ['UC48', 'promotions', 'POST'],
  ['UC49', 'feedback', 'POST'],
  ['UC50', 'approvals', 'POST'],
  ['UC51', 'approvals', 'POST'],
  ['UC52', 'reporting', 'GET'],
  ['UC53', 'reporting', 'GET'],
  ['UC54', 'dashboard', 'GET'],
  ['UC55', 'pricing', 'POST'],
  ['UC56', 'approvals', 'POST'],
  ['UC57', 'approvals', 'POST'],
  ['UC58', 'approvals', 'POST'],
  ['UC59', 'reporting', 'GET'],
  ['UC60', 'users', 'POST'],
  ['UC61', 'rbac', 'POST'],
  ['UC62', 'users', 'PATCH'],
  ['UC63', 'auth', 'POST'],
  ['UC64', 'audit', 'GET'],
];

// Direct role grants matching baseline RBAC matrix.
// Owner is intentionally scoped to UC54..UC59 and never granted UC60..UC64 implicitly.
const ROLE_GRANTS = {
  ACCOUNT_USER: ['UC02', 'UC03'],
  CUSTOMER: ['UC09', 'UC10', 'UC11', 'UC13', 'UC14', 'UC15', 'UC16', 'UC17', 'UC18', 'UC19'],
  SALES_STAFF: ['UC12', 'UC20', 'UC21', 'UC22', 'UC23', 'UC24', 'UC25'],
  WAREHOUSE_STAFF: ['UC26', 'UC27', 'UC28', 'UC29', 'UC30', 'UC31', 'UC32'],
  TECHNICIAN: ['UC33', 'UC34', 'UC35', 'UC36', 'UC37'],
  ACCOUNTANT: ['UC12', 'UC38', 'UC39', 'UC40', 'UC41', 'UC42', 'UC43', 'UC44', 'UC45'],
  MANAGER: ['UC46', 'UC47', 'UC48', 'UC49', 'UC50', 'UC51', 'UC52', 'UC53'],
  OWNER: ['UC54', 'UC55', 'UC56', 'UC57', 'UC58', 'UC59'],
  ADMIN: ['UC60', 'UC61', 'UC62', 'UC63', 'UC64'],
};

const CORE_SYSTEM_SETTINGS = [
  ['LOGIN_MAX_ATTEMPTS', '5'],
  ['LOGIN_BLOCK_MINUTES', '15'],
  ['PASSWORD_MIN_LENGTH', '8'],
  ['PASSWORD_MAX_LENGTH', '64'],
  ['PASSWORD_REQUIRE_UPPERCASE', 'true'],
  ['PASSWORD_REQUIRE_LOWERCASE', 'true'],
  ['PASSWORD_REQUIRE_NUMBER', 'true'],
  ['PASSWORD_REQUIRE_SPECIAL_CHAR', 'true'],
  ['PASSWORD_REUSE_CURRENT_ALLOWED', 'false'],
  ['PASSWORD_PERIODIC_CHANGE_REQUIRED', 'false'],
  ['SESSION_IDLE_MINUTES', '30'],
  ['SESSION_ABSOLUTE_HOURS', '24'],
  ['LIMITED_SESSION_MINUTES', '15'],
  ['TEMP_PASSWORD_HOURS', '24'],
  ['OTP_TTL_MINUTES', '5'],
  ['OTP_MAX_ATTEMPTS', '5'],
  ['OTP_RESEND_SECONDS', '60'],
  ['OTP_MAX_SENDS', '3'],
  ['HOLD_TTL_MINUTES', '15'],
  ['PUBLIC_LOW_STOCK_THRESHOLD', '3'],
  ['MANAGER_PO_LIMIT', '50000000'],
  ['MAX_IMAGES_PER_SKU', '8'],
  ['MAX_IMAGE_MB', '5'],
  ['POS_DRAFT_TTL_DAYS', '7'],
  ['RETURN_WINDOW_DAYS', '7'],
  ['PROMOTION_MAX_PER_ORDER', '1'],
  ['FEEDBACK_SLA_HOURS', '48'],
  ['AUDIT_RETENTION_DAYS', '365'],
];

const REQUIRED_RUNTIME_SETTINGS = [
  'LOGIN_MAX_ATTEMPTS',
  'LOGIN_BLOCK_MINUTES',
  'SESSION_IDLE_MINUTES',
  'SESSION_ABSOLUTE_HOURS',
  'LIMITED_SESSION_MINUTES',
  'TEMP_PASSWORD_HOURS',
  'OTP_TTL_MINUTES',
  'OTP_MAX_ATTEMPTS',
  'OTP_RESEND_SECONDS',
  'OTP_MAX_SENDS',
  'HOLD_TTL_MINUTES',
  'PUBLIC_LOW_STOCK_THRESHOLD',
  'MANAGER_PO_LIMIT',
  'POS_DRAFT_TTL_DAYS',
  'RETURN_WINDOW_DAYS',
  'FEEDBACK_SLA_HOURS',
];

// Option 1B accounts: genesis ADMIN + OWNER plus 5 operational staff and 1 demo customer.
// All use distinct non-public usernames, unique CSPRNG temporary passwords and must_change_password=true.
const DEMO_ACCOUNTS_1B = [
  {
    username: 'ecobike_admin',
    email: 'ecobike-admin@example.test',
    roleCode: 'ADMIN',
    kind: 'STAFF',
    employeeCode: 'NV-DEMO-01',
    department: 'Quản trị hệ thống',
    note: 'Genesis ADMIN (UC60..UC64)',
  },
  {
    username: 'ecobike_owner',
    email: 'ecobike-owner@example.test',
    roleCode: 'OWNER',
    kind: 'STAFF',
    employeeCode: 'NV-DEMO-02',
    department: 'Chủ cửa hàng',
    note: 'Genesis OWNER (UC54..UC59)',
  },
  {
    username: 'ecobike_sales',
    email: 'ecobike-sales@example.test',
    roleCode: 'SALES_STAFF',
    kind: 'STAFF',
    employeeCode: 'NV-DEMO-03',
    department: 'Bán hàng',
    note: 'Nhân viên bán hàng (UC12, UC20..UC25)',
  },
  {
    username: 'ecobike_warehouse',
    email: 'ecobike-warehouse@example.test',
    roleCode: 'WAREHOUSE_STAFF',
    kind: 'STAFF',
    employeeCode: 'NV-DEMO-04',
    department: 'Kho vận',
    note: 'Nhân viên kho (UC26..UC32)',
  },
  {
    username: 'ecobike_tech',
    email: 'ecobike-tech@example.test',
    roleCode: 'TECHNICIAN',
    kind: 'STAFF',
    employeeCode: 'NV-DEMO-05',
    department: 'Kỹ thuật bảo hành',
    note: 'Kỹ thuật viên (UC33..UC37)',
  },
  {
    username: 'ecobike_accountant',
    email: 'ecobike-accountant@example.test',
    roleCode: 'ACCOUNTANT',
    kind: 'STAFF',
    employeeCode: 'NV-DEMO-06',
    department: 'Kế toán',
    note: 'Kế toán (UC12, UC38..UC45)',
  },
  {
    username: 'ecobike_manager',
    email: 'ecobike-manager@example.test',
    roleCode: 'MANAGER',
    kind: 'STAFF',
    employeeCode: 'NV-DEMO-07',
    department: 'Quản lý cửa hàng',
    note: 'Quản lý (UC46..UC53)',
  },
  {
    username: 'ecobike_customer',
    email: 'ecobike-customer@example.test',
    roleCode: 'CUSTOMER',
    kind: 'CUSTOMER',
    fullName: '[DEMO] Khách hàng thử nghiệm',
    phone: '0900000101',
    note: 'Khách hàng mẫu (UC09..UC19)',
  },
];

// Option 2A minimal [DEMO] catalog + balanced OPENING stock (zero orders/payments/debts/images).
const DEMO_CATALOG_2A = {
  vehicleTypes: [
    { code: 'BICYCLE', name: 'Xe đạp' },
    { code: 'E_BICYCLE', name: 'Xe đạp điện' },
    { code: 'E_MOTORBIKE', name: 'Xe máy điện' },
  ],
  rootCategories: ['Xe', 'Phụ kiện'],
  childCategories: [
    { name: 'Xe địa hình', parentName: 'Xe' },
    { name: 'Xe điện', parentName: 'Xe' },
    { name: 'Mũ & Phụ tùng', parentName: 'Phụ kiện' },
  ],
  brands: [{ name: 'EcoBike Demo', status: 'ACTIVE' }],
  warrantyPolicy: {
    versionCode: 'DEMO-V1',
    vehicleMonths: 12,
    batteryMonths: 6,
    motorMonths: 12,
    terms:
      '[DEMO] Chính sách bảo hành minh họa 12 tháng khung xe, 6 tháng pin/ắc-quy, 12 tháng động cơ (dữ liệu bản nộp, chưa phải cam kết thương mại).',
    maintenanceSchedule: '[DEMO] Kiểm tra bảo dưỡng định kỳ mỗi 3 tháng hoặc 500 km.',
  },
  products: [
    {
      sku: 'DEMO-XD-01',
      name: '[DEMO] Xe đạp địa hình Trail 27.5',
      productKind: 'VEHICLE',
      categoryName: 'Xe địa hình',
      brandName: 'EcoBike Demo',
      vehicleTypeCode: 'BICYCLE',
      listPrice: '5500000.00',
      costPriceReference: '4000000.00',
      warrantyMonths: 12,
      batteryWarrantyMonths: 0,
      warrantyPolicyVersion: 'DEMO-V1',
      color: 'Xanh rừng',
      description: '[DEMO] Xe đạp địa hình minh họa cho danh mục và luồng xuất kho số khung.',
      bicycleSpecs: {
        frameMaterial: 'Hợp kim nhôm',
        gearCount: 21,
        brakeType: 'Phanh đĩa cơ',
        frameSize: 'M',
        wheelSizeIn: '27.50',
      },
      openingQty: 4,
      minQuantity: 2,
      units: [
        { frameNumber: 'DEMO-FR-XD01-01', motorNumber: null, batterySerial: null },
        { frameNumber: 'DEMO-FR-XD01-02', motorNumber: null, batterySerial: null },
        { frameNumber: 'DEMO-FR-XD01-03', motorNumber: null, batterySerial: null },
        { frameNumber: 'DEMO-FR-XD01-04', motorNumber: null, batterySerial: null },
      ],
    },
    {
      sku: 'DEMO-XD-02',
      name: '[DEMO] Xe đạp thành phố Urban 26',
      productKind: 'VEHICLE',
      categoryName: 'Xe địa hình',
      brandName: 'EcoBike Demo',
      vehicleTypeCode: 'BICYCLE',
      listPrice: '4200000.00',
      costPriceReference: '3000000.00',
      warrantyMonths: 12,
      batteryWarrantyMonths: 0,
      warrantyPolicyVersion: 'DEMO-V1',
      color: 'Trắng ngà',
      description: '[DEMO] Xe đạp đi phố minh họa cho kịch bản đặt hàng trực tuyến.',
      bicycleSpecs: {
        frameMaterial: 'Nhôm nhẹ',
        gearCount: 7,
        brakeType: 'Phanh đĩa',
        frameSize: 'M',
        wheelSizeIn: '26.00',
      },
      openingQty: 3,
      minQuantity: 2,
      units: [
        { frameNumber: 'DEMO-FR-XD02-01', motorNumber: null, batterySerial: null },
        { frameNumber: 'DEMO-FR-XD02-02', motorNumber: null, batterySerial: null },
        { frameNumber: 'DEMO-FR-XD02-03', motorNumber: null, batterySerial: null },
      ],
    },
    {
      sku: 'DEMO-XE-01',
      name: '[DEMO] Xe đạp điện City E-Bike 48V',
      productKind: 'VEHICLE',
      categoryName: 'Xe điện',
      brandName: 'EcoBike Demo',
      vehicleTypeCode: 'E_BICYCLE',
      listPrice: '11800000.00',
      costPriceReference: '8200000.00',
      warrantyMonths: 12,
      batteryWarrantyMonths: 6,
      warrantyPolicyVersion: 'DEMO-V1',
      color: 'Xanh dương',
      description: '[DEMO] Xe đạp điện minh họa có số khung, động cơ và serial pin.',
      electricSpecs: {
        batteryType: 'Li-ion 48V',
        voltage: '48.00',
        capacity: '15.00',
        motorPower: 350,
        rangeKm: '50.00',
        requiresPlate: false,
        motorWarrantyMonths: 12,
      },
      openingQty: 3,
      minQuantity: 2,
      units: [
        {
          frameNumber: 'DEMO-FR-XE01-01',
          motorNumber: 'DEMO-MT-XE01-01',
          batterySerial: 'DEMO-BT-XE01-01',
        },
        {
          frameNumber: 'DEMO-FR-XE01-02',
          motorNumber: 'DEMO-MT-XE01-02',
          batterySerial: 'DEMO-BT-XE01-02',
        },
        {
          frameNumber: 'DEMO-FR-XE01-03',
          motorNumber: 'DEMO-MT-XE01-03',
          batterySerial: 'DEMO-BT-XE01-03',
        },
      ],
    },
    {
      sku: 'DEMO-XE-02',
      name: '[DEMO] Xe máy điện Eco Scooter S1',
      productKind: 'VEHICLE',
      categoryName: 'Xe điện',
      brandName: 'EcoBike Demo',
      vehicleTypeCode: 'E_MOTORBIKE',
      listPrice: '18500000.00',
      costPriceReference: '13200000.00',
      warrantyMonths: 12,
      batteryWarrantyMonths: 6,
      warrantyPolicyVersion: 'DEMO-V1',
      color: 'Đỏ đậm',
      description: '[DEMO] Xe máy điện minh họa thuộc nhóm cần đăng ký biển số.',
      electricSpecs: {
        batteryType: 'LFP 60V',
        voltage: '60.00',
        capacity: '22.00',
        motorPower: 1500,
        rangeKm: '75.00',
        requiresPlate: true,
        motorWarrantyMonths: 12,
      },
      openingQty: 2,
      minQuantity: 2,
      units: [
        {
          frameNumber: 'DEMO-FR-XE02-01',
          motorNumber: 'DEMO-MT-XE02-01',
          batterySerial: 'DEMO-BT-XE02-01',
        },
        {
          frameNumber: 'DEMO-FR-XE02-02',
          motorNumber: 'DEMO-MT-XE02-02',
          batterySerial: 'DEMO-BT-XE02-02',
        },
      ],
    },
    {
      sku: 'DEMO-PK-01',
      name: '[DEMO] Mũ bảo hiểm thể thao EcoHelmet',
      productKind: 'ACCESSORY',
      categoryName: 'Mũ & Phụ tùng',
      brandName: 'EcoBike Demo',
      vehicleTypeCode: null,
      listPrice: '280000.00',
      costPriceReference: '160000.00',
      warrantyMonths: 0,
      batteryWarrantyMonths: 0,
      warrantyPolicyVersion: null,
      color: 'Đen nhám',
      description: '[DEMO] Phụ kiện mũ bảo hiểm kiểm soát tồn kho theo số lượng.',
      openingQty: 15,
      minQuantity: 5,
      units: [],
    },
    {
      sku: 'DEMO-PK-02',
      name: '[DEMO] Bộ má phanh đĩa EcoBrake',
      productKind: 'ACCESSORY',
      categoryName: 'Mũ & Phụ tùng',
      brandName: 'EcoBike Demo',
      vehicleTypeCode: null,
      listPrice: '150000.00',
      costPriceReference: '85000.00',
      warrantyMonths: 0,
      batteryWarrantyMonths: 0,
      warrantyPolicyVersion: null,
      color: 'Đen',
      description: '[DEMO] Phụ tùng má phanh thay thế phục vụ bán lẻ và sửa chữa.',
      openingQty: 20,
      minQuantity: 5,
      units: [],
    },
  ],
  suppliers: [
    { code: 'NCC-DEMO-01', name: '[DEMO] Công ty Xe đạp Miền Trung', status: 'ACTIVE' },
    { code: 'NCC-DEMO-02', name: '[DEMO] Nhà phân phối Linh kiện EcoParts', status: 'ACTIVE' },
  ],
  carriers: [
    { name: '[DEMO] Giao hàng nội thành EcoShip', status: 'ACTIVE' },
    { name: '[DEMO] Vận tải liên tỉnh DemoExpress', status: 'ACTIVE' },
  ],
  promotions: [
    {
      code: 'DEMO10',
      discountType: 'PERCENTAGE',
      discountValue: '10.00',
      minOrder: '0.00',
      channelScope: 'ALL',
      maxUses: 100,
      stackable: false,
      status: 'ACTIVE',
      scopeType: 'ALL',
      isPublic: true,
      maxDiscount: '1000000.00',
    },
    {
      code: 'DEMO500K',
      discountType: 'FIXED',
      discountValue: '500000.00',
      minOrder: '5000000.00',
      channelScope: 'ALL',
      maxUses: 50,
      stackable: false,
      status: 'ACTIVE',
      scopeType: 'ALL',
      isPublic: true,
      maxDiscount: '500000.00',
    },
  ],
  defaultMonthlyPoBudgetVnd: '150000000',
};

function currentVietnamMonth(now = new Date()) {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
  }).format(now);
  return formatted.slice(0, 7);
}

function validateFoundationSpec() {
  const roleCodes = new Set(ROLES.map((r) => r.code));
  const permCodes = new Set(PERMISSIONS.map((p) => p[0]));
  if (roleCodes.size !== 9) {
    throw new Error('INVALID_ROLE_SET');
  }
  if (permCodes.size !== 64) {
    throw new Error('INVALID_PERMISSION_SET');
  }
  for (const [roleCode, codes] of Object.entries(ROLE_GRANTS)) {
    if (!roleCodes.has(roleCode)) {
      throw new Error(`UNKNOWN_ROLE:${roleCode}`);
    }
    for (const code of codes) {
      if (!permCodes.has(code)) {
        throw new Error(`UNKNOWN_PERMISSION:${code}`);
      }
    }
  }
  if (ROLE_GRANTS.OWNER.some((c) => /^UC6[0-4]$/.test(c))) {
    throw new Error('OWNER_MUST_NOT_RECEIVE_ADMIN_GRANTS');
  }
  const settingMap = new Map(CORE_SYSTEM_SETTINGS);
  for (const key of REQUIRED_RUNTIME_SETTINGS) {
    const val = Number(settingMap.get(key));
    if (!Number.isSafeInteger(val) || val <= 0) {
      throw new Error(`INVALID_SETTING:${key}`);
    }
  }
  return {
    rolesCount: ROLES.length,
    permissionsCount: PERMISSIONS.length,
    settingsCount: CORE_SYSTEM_SETTINGS.length,
  };
}

function validateDemoDatasetSpec() {
  const foundation = validateFoundationSpec();
  const roleCodes = new Set(ROLES.filter((r) => !r.isAbstract).map((r) => r.code));
  const usernames = new Set();
  const emails = new Set();
  const empCodes = new Set();

  for (const acc of DEMO_ACCOUNTS_1B) {
    if (!roleCodes.has(acc.roleCode)) {
      throw new Error(`INVALID_DEMO_ACCOUNT_ROLE:${acc.roleCode}`);
    }
    if (/^demo_/i.test(acc.username)) {
      throw new Error(`PUBLIC_DEV_USERNAME_FORBIDDEN:${acc.username}`);
    }
    if (usernames.has(acc.username) || emails.has(acc.email)) {
      throw new Error(`DUPLICATE_ACCOUNT_IDENTITY:${acc.username}`);
    }
    usernames.add(acc.username);
    emails.add(acc.email);
    if (acc.kind === 'STAFF') {
      if (!acc.employeeCode || empCodes.has(acc.employeeCode)) {
        throw new Error(`DUPLICATE_EMPLOYEE_CODE:${acc.employeeCode}`);
      }
      empCodes.add(acc.employeeCode);
    }
  }

  for (const roleCode of roleCodes) {
    if (!DEMO_ACCOUNTS_1B.some((a) => a.roleCode === roleCode)) {
      throw new Error(`MISSING_ROLE_DEMO_ACCOUNT:${roleCode}`);
    }
  }

  const frames = new Set();
  const motors = new Set();
  for (const prod of DEMO_CATALOG_2A.products) {
    if (!prod.name.startsWith('[DEMO]')) {
      throw new Error(`MISSING_DEMO_LABEL:${prod.sku}`);
    }
    if (prod.productKind === 'VEHICLE') {
      if (!prod.vehicleTypeCode || prod.units.length !== prod.openingQty) {
        throw new Error(`VEHICLE_UNIT_COUNT_MISMATCH:${prod.sku}`);
      }
      for (const u of prod.units) {
        if (!u.frameNumber || frames.has(u.frameNumber)) {
          throw new Error(`DUPLICATE_FRAME:${u.frameNumber}`);
        }
        frames.add(u.frameNumber);
        if (u.motorNumber) {
          if (motors.has(u.motorNumber)) {
            throw new Error(`DUPLICATE_MOTOR:${u.motorNumber}`);
          }
          motors.add(u.motorNumber);
        }
      }
    } else if (prod.productKind === 'ACCESSORY') {
      if (prod.vehicleTypeCode !== null || prod.units.length !== 0 || prod.openingQty <= 0) {
        throw new Error(`INVALID_ACCESSORY_STOCK:${prod.sku}`);
      }
    } else {
      throw new Error(`UNKNOWN_PRODUCT_KIND:${prod.sku}`);
    }
  }

  return {
    ...foundation,
    accountsCount: DEMO_ACCOUNTS_1B.length,
    productsCount: DEMO_CATALOG_2A.products.length,
    vehicleUnitsCount: frames.size,
  };
}

module.exports = {
  CORE_SYSTEM_SETTINGS,
  DEMO_ACCOUNTS_1B,
  DEMO_CATALOG_2A,
  PERMISSIONS,
  REQUIRED_RUNTIME_SETTINGS,
  ROLES,
  ROLE_GRANTS,
  currentVietnamMonth,
  validateDemoDatasetSpec,
  validateFoundationSpec,
};
