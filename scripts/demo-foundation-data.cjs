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

module.exports = {
  CORE_SYSTEM_SETTINGS,
  PERMISSIONS,
  REQUIRED_RUNTIME_SETTINGS,
  ROLES,
  ROLE_GRANTS,
  validateFoundationSpec,
};
