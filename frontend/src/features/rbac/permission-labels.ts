export const UC_PERMISSION_TITLES: Readonly<Record<string, string>> = {
  UC01: 'Đăng nhập',
  UC02: 'Đăng xuất',
  UC03: 'Đổi mật khẩu',
  UC04: 'Xem sản phẩm',
  UC05: 'Tìm kiếm – Lọc sản phẩm',
  UC06: 'Đăng ký tài khoản',
  UC07: 'Xác minh tài khoản (OTP/link)',
  UC08: 'Đặt lại mật khẩu',
  UC09: 'Cập nhật thông tin cá nhân',
  UC10: 'Quản lý giỏ hàng',
  UC11: 'Đặt hàng / checkout',
  UC12: 'Xử lý / ghi nhận thanh toán',
  UC13: 'Tra cứu / theo dõi đơn',
  UC14: 'Yêu cầu hủy đơn',
  UC15: 'Yêu cầu đổi trả',
  UC16: 'Xem lịch sử mua hàng',
  UC17: 'Gửi yêu cầu bảo hành',
  UC18: 'Tra cứu bảo hành',
  UC19: 'Gửi phản hồi / khiếu nại',
  UC20: 'Xử lý đơn hàng online',
  UC21: 'Bán hàng tại quầy (POS)',
  UC22: 'Lập / điều chỉnh hóa đơn',
  UC23: 'Áp dụng khuyến mãi',
  UC24: 'Quản lý thông tin khách hàng',
  UC25: 'Tiếp nhận đổi trả',
  UC26: 'Quản lý dữ liệu kỹ thuật sản phẩm',
  UC27: 'Nhập hàng / kiểm tra QC',
  UC28: 'Giữ hàng / xuất kho',
  UC29: 'Theo dõi / cảnh báo tồn thấp',
  UC30: 'Kiểm kê kho',
  UC31: 'Lập đơn đặt hàng nhập',
  UC32: 'Theo dõi vận chuyển',
  UC33: 'Tiếp nhận yêu cầu bảo hành',
  UC34: 'Kiểm tra điều kiện bảo hành',
  UC35: 'Lập và xử lý phiếu sửa chữa',
  UC36: 'Xuất / hoàn phụ tùng sửa chữa',
  UC37: 'Cập nhật tiến độ sửa chữa',
  UC38: 'Quản lý hóa đơn',
  UC39: 'Đối soát giao dịch thanh toán',
  UC40: 'Quản lý & đối soát công nợ',
  UC41: 'Thanh toán cho nhà cung cấp',
  UC42: 'Xử lý hoàn tiền',
  UC43: 'Quản lý thu chi / sổ quỹ',
  UC44: 'Báo cáo doanh thu / tài chính nội bộ',
  UC45: 'Xuất báo cáo (Excel/PDF)',
  UC46: 'Quản lý nhân viên',
  UC47: 'Quản lý nhà cung cấp',
  UC48: 'Quản lý chính sách khuyến mãi',
  UC49: 'Quản lý phản hồi / khiếu nại',
  UC50: 'Duyệt đơn nhập thông thường',
  UC51: 'Duyệt đổi trả thông thường',
  UC52: 'Xem báo cáo doanh thu',
  UC53: 'Xem báo cáo tồn kho',
  UC54: 'Xem dashboard tổng quan',
  UC55: 'Quyết định giá / chính sách bán',
  UC56: 'Duyệt giảm giá vượt mức',
  UC57: 'Duyệt ngoại lệ đổi trả / bảo hành',
  UC58: 'Duyệt đơn nhập giá trị lớn',
  UC59: 'Xem báo cáo lợi nhuận',
  UC60: 'Tạo tài khoản nhân sự',
  UC61: 'Phân quyền',
  UC62: 'Khóa / mở khóa tài khoản',
  UC63: 'Đặt lại mật khẩu tài khoản',
  UC64: 'Xem nhật ký hệ thống',
};

export const RBAC_MODULE_LABELS: Readonly<Record<string, string>> = {
  auth: 'Xác thực & tài khoản',
  products: 'Sản phẩm',
  customers: 'Khách hàng',
  carts: 'Giỏ hàng',
  orders: 'Đơn hàng',
  pos: 'Bán hàng tại quầy (POS)',
  payments: 'Thanh toán',
  returns: 'Đổi trả',
  warranties: 'Bảo hành',
  feedback: 'Phản hồi & khiếu nại',
  invoices: 'Hóa đơn',
  promotions: 'Khuyến mãi',
  'goods-receipts': 'Nhập hàng & kiểm tra QC',
  inventory: 'Kho hàng',
  'stock-counts': 'Kiểm kê kho',
  procurement: 'Đặt hàng nhập',
  shipping: 'Vận chuyển',
  repairs: 'Sửa chữa',
  reconciliation: 'Đối soát thanh toán',
  debts: 'Công nợ',
  cash: 'Thu chi & sổ quỹ',
  reporting: 'Báo cáo',
  employees: 'Nhân viên',
  suppliers: 'Nhà cung cấp',
  approvals: 'Phê duyệt',
  dashboard: 'Tổng quan điều hành',
  pricing: 'Giá & chính sách bán',
  users: 'Tài khoản hệ thống',
  rbac: 'Phân quyền',
  audit: 'Nhật ký hệ thống',
};

export const RBAC_ACTION_LABELS: Readonly<Record<string, string>> = {
  GET: 'Xem / tra cứu',
  POST: 'Tạo / thực hiện',
  PATCH: 'Cập nhật',
  PUT: 'Thay thế / cập nhật',
  DELETE: 'Xóa / hủy',
  READ: 'Xem / tra cứu',
  CREATE: 'Tạo mới',
  UPDATE: 'Cập nhật',
  MANAGE: 'Quản lý / xử lý',
  LOGOUT: 'Đăng xuất',
};

/** Resolve a readable Vietnamese permission title with a safe fallback for unknown codes. */
export function getPermissionTitle(code: string): string {
  const normalized = code.trim().toUpperCase();
  if (!normalized) {
    return 'Quyền chưa định danh';
  }
  return UC_PERMISSION_TITLES[normalized] ?? `Quyền chưa định danh (${code.trim()})`;
}

/** Resolve a readable Vietnamese module name with a safe fallback. */
export function getModuleLabel(moduleName: string): string {
  const normalized = moduleName.trim().toLowerCase();
  if (!normalized) {
    return 'Chưa phân nhóm';
  }
  return RBAC_MODULE_LABELS[normalized] ?? moduleName.trim();
}

/** Resolve a readable Vietnamese action verb with a safe fallback. */
export function getActionLabel(action: string): string {
  const normalized = action.trim().toUpperCase();
  if (!normalized) {
    return 'Chưa xác định';
  }
  return RBAC_ACTION_LABELS[normalized] ?? action.trim();
}

/** Format a permission concisely as "<Vietnamese Title> (UCxx)" for picklists and diffs. */
export function formatPermissionLabel(code: string): string {
  const trimmed = code.trim();
  const normalized = trimmed.toUpperCase();
  if (!trimmed) {
    return 'Quyền chưa định danh';
  }
  const known = UC_PERMISSION_TITLES[normalized];
  return known ? `${known} (${trimmed})` : `Quyền chưa định danh (${trimmed})`;
}

/** Format a full option label with Vietnamese title, code, module, and action. */
export function formatPermissionOption(permission: {
  code: string;
  module: string;
  action: string;
}): string {
  return `${formatPermissionLabel(permission.code)} · ${getModuleLabel(permission.module)} · ${getActionLabel(permission.action)}`;
}

/** Build the searchable text for filtering permissions by Vietnamese title, code, module, or action. */
export function permissionSearchText(permission: {
  code: string;
  module: string;
  action: string;
}): string {
  return [
    permission.code,
    getPermissionTitle(permission.code),
    permission.module,
    getModuleLabel(permission.module),
    permission.action,
    getActionLabel(permission.action),
  ]
    .join(' ')
    .toLowerCase();
}
