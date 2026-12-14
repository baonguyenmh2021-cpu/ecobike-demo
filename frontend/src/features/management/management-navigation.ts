import { ApiRequestError,requestJson } from '../../services/http-client';
import type { AuthSession } from '../auth/auth.api';
import { countOwnerAccess } from '../stock-counts/stock-count-approvals.api';
import { staffApprovalAccess } from '../users/staff-approvals.api';

export interface StaffCapabilities {
  staffOwner: boolean;
  staffProposer: boolean;
  countOwner: boolean;
  countAccountant: boolean;
  receiptDispositionOwner?: boolean;
  receiptDispositionWarehouse?: boolean;
}

export const EMPTY_STAFF_CAPABILITIES: StaffCapabilities = {
  staffOwner: false,
  staffProposer: false,
  countOwner: false,
  countAccountant: false,
  receiptDispositionOwner: false,
  receiptDispositionWarehouse: false,
};

export interface ManagementNavItem {
  id: string;
  to: string;
  label: string;
  accountLinkLabel?: string;
  description: string;
  groupId: ManagementGroupId;
  end?: boolean;
  routePatterns: string[];
  isAllowed: (session: AuthSession, caps: StaffCapabilities) => boolean;
}

export type ManagementGroupId =
  | 'sales'
  | 'warehouse'
  | 'aftersales'
  | 'finance'
  | 'approvals'
  | 'reports'
  | 'admin';

export interface ManagementGroupMeta {
  id: ManagementGroupId;
  title: string;
  summary: string;
}

export const MANAGEMENT_GROUPS: readonly ManagementGroupMeta[] = [
  {
    id: 'sales',
    title: 'Bán hàng & Khuyến mãi',
    summary: 'Đơn online, bán tại quầy (POS), khách hàng, đổi trả và khuyến mãi.',
  },
  {
    id: 'warehouse',
    title: 'Kho & Nhập hàng',
    summary: 'Xuất kho, vận chuyển, đơn nhập hàng, kiểm tra QC, kiểm kê và SKU.',
  },
  {
    id: 'aftersales',
    title: 'Bảo hành & Sửa chữa',
    summary: 'Tiếp nhận bảo hành, đánh giá điều kiện và xử lý phiếu sửa chữa.',
  },
  {
    id: 'finance',
    title: 'Kế toán & Công nợ',
    summary: 'Thanh toán, đối soát ngân hàng, hoàn tiền, hóa đơn, thu chi và công nợ.',
  },
  {
    id: 'approvals',
    title: 'Phê duyệt & Điều hành',
    summary: 'Tổng quan điều hành và các luồng phê duyệt độc lập theo thẩm quyền.',
  },
  {
    id: 'reports',
    title: 'Báo cáo',
    summary: 'Doanh thu, tồn kho, tài chính nội bộ và lợi nhuận được cấp quyền.',
  },
  {
    id: 'admin',
    title: 'Nhân sự & Quản trị',
    summary: 'Hồ sơ nhân viên, tài khoản, phân quyền RBAC và nhật ký hệ thống.',
  },
];

const hasPerm = (session: AuthSession, ...codes: string[]): boolean =>
  session.sessionScope === 'FULL' && codes.some((code) => session.permissions.includes(code));

export const MANAGEMENT_ITEMS: readonly ManagementNavItem[] = [
  // Sales & Promotions
  {
    id: 'orders',
    to: '/management/orders',
    label: 'Đơn online',
    accountLinkLabel: 'Xử lý đơn online',
    description: 'Xác nhận đơn đặt hàng online và theo dõi giữ hàng.',
    groupId: 'sales',
    routePatterns: ['/management/orders', '/management/orders/*'],
    isAllowed: (s) => hasPerm(s, 'UC20'),
  },
  {
    id: 'pos',
    to: '/management/pos',
    label: 'Bán tại quầy (POS)',
    description: 'Lập đơn bán trực tiếp, áp dụng khuyến mãi và thu tiền tại quầy.',
    groupId: 'sales',
    routePatterns: ['/management/pos'],
    isAllowed: (s) => hasPerm(s, 'UC21'),
  },
  {
    id: 'customers',
    to: '/management/customers',
    label: 'Khách hàng',
    accountLinkLabel: 'Khách hàng tại quầy',
    description: 'Tra cứu, tạo và cập nhật hồ sơ khách hàng phục vụ bán hàng.',
    groupId: 'sales',
    routePatterns: ['/management/customers', '/management/customers/*'],
    isAllowed: (s) => hasPerm(s, 'UC24'),
  },
  {
    id: 'returns',
    to: '/management/returns',
    label: 'Đổi trả & QC',
    description: 'Tiếp nhận hàng trả, kiểm tra tình trạng và duyệt đổi trả thông thường.',
    groupId: 'sales',
    routePatterns: ['/management/returns', '/management/returns/*'],
    isAllowed: (s) => hasPerm(s, 'UC25', 'UC51', 'UC57'),
  },
  {
    id: 'promotions-quote',
    to: '/management/promotions/quote',
    label: 'Kiểm tra khuyến mãi',
    description: 'Tính thử và kiểm tra điều kiện áp dụng mã khuyến mãi.',
    groupId: 'sales',
    routePatterns: ['/management/promotions/quote'],
    isAllowed: (s) => hasPerm(s, 'UC23'),
  },
  {
    id: 'promotions',
    to: '/management/promotions',
    label: 'Khuyến mãi',
    description: 'Thiết lập và quản lý chương trình khuyến mãi bán hàng.',
    groupId: 'sales',
    routePatterns: ['/management/promotions', '/management/promotions/new', '/management/promotions/:id'],
    isAllowed: (s) => hasPerm(s, 'UC48'),
  },
  {
    id: 'feedback',
    to: '/management/feedback',
    label: 'Phản hồi',
    accountLinkLabel: 'Quản lý phản hồi',
    description: 'Phân công và xử lý phản hồi, khiếu nại từ khách hàng.',
    groupId: 'sales',
    routePatterns: ['/management/feedback', '/management/feedback/*'],
    isAllowed: (s) => hasPerm(s, 'UC49'),
  },

  // Warehouse & Procurement
  {
    id: 'inventory-reservations',
    to: '/management/inventory/reservations',
    label: 'Xuất kho',
    accountLinkLabel: 'Xuất hàng đã giữ',
    description: 'Xuất kho linh kiện/xe và gán số khung theo đơn giữ hàng.',
    groupId: 'warehouse',
    routePatterns: ['/management/inventory/reservations', '/management/inventory/reservations/*'],
    isAllowed: (s) => hasPerm(s, 'UC28'),
  },
  {
    id: 'shipments',
    to: '/management/shipments',
    label: 'Vận chuyển',
    description: 'Cập nhật giao hàng xuất kho và ghi nhận hàng nhập về kho.',
    groupId: 'warehouse',
    routePatterns: ['/management/shipments'],
    isAllowed: (s) => hasPerm(s, 'UC32'),
  },
  {
    id: 'purchase-orders',
    to: '/management/purchase-orders',
    label: 'Đặt hàng nhập',
    description: 'Lập, trình duyệt và theo dõi đơn đặt hàng nhà cung cấp.',
    groupId: 'warehouse',
    routePatterns: [
      '/management/purchase-orders',
      '/management/purchase-orders/new',
      '/management/purchase-orders/*',
    ],
    isAllowed: (s) => hasPerm(s, 'UC31'),
  },
  {
    id: 'goods-receipts',
    to: '/management/goods-receipts',
    label: 'Nhận hàng & QC',
    description: 'Lập phiếu nhập kho và kiểm tra chất lượng hàng nhập.',
    groupId: 'warehouse',
    routePatterns: ['/management/goods-receipts', '/management/goods-receipts/*'],
    isAllowed: (s) => hasPerm(s, 'UC27'),
  },
  {
    id: 'stock-counts',
    to: '/management/stock-counts',
    label: 'Kiểm kê kho',
    description: 'Chụp ảnh tồn kho, lập phiếu kiểm kê và bổ sung chứng từ dư/thu hồi.',
    groupId: 'warehouse',
    routePatterns: [
      '/management/stock-counts',
      '/management/stock-counts/new',
      '/management/stock-counts/*',
    ],
    isAllowed: (s) => hasPerm(s, 'UC30'),
  },
  {
    id: 'inventory-alerts',
    to: '/management/inventory/alerts',
    label: 'Cảnh báo tồn',
    description: 'Theo dõi SKU dưới ngưỡng tồn an toàn và lịch sử thông báo.',
    groupId: 'warehouse',
    routePatterns: [
      '/management/inventory/alerts',
      '/management/inventory/alerts/notifications',
    ],
    isAllowed: (s) => hasPerm(s, 'UC29'),
  },
  {
    id: 'products',
    to: '/management/products',
    label: 'Dữ liệu kỹ thuật SKU',
    description: 'Soạn dữ liệu kỹ thuật SKU nháp và trình duyệt kích hoạt.',
    groupId: 'warehouse',
    routePatterns: [
      '/management/products',
      '/management/products/new',
      '/management/products/*',
    ],
    isAllowed: (s) => hasPerm(s, 'UC26'),
  },
  {
    id: 'suppliers',
    to: '/management/suppliers',
    label: 'Nhà cung cấp',
    description: 'Quản lý danh mục, trạng thái và lịch sử nhà cung cấp.',
    groupId: 'warehouse',
    routePatterns: ['/management/suppliers', '/management/suppliers/*'],
    isAllowed: (s) => hasPerm(s, 'UC47'),
  },

  // After-sales (Tech)
  {
    id: 'warranties',
    to: '/management/warranties',
    label: 'Bảo hành',
    description: 'Tiếp nhận yêu cầu bảo hành và đánh giá điều kiện theo chính sách.',
    groupId: 'aftersales',
    routePatterns: ['/management/warranties', '/management/warranties/*'],
    isAllowed: (s) => hasPerm(s, 'UC33', 'UC34', 'UC57'),
  },
  {
    id: 'repairs',
    to: '/management/repairs',
    label: 'Sửa chữa',
    description: 'Quản lý phiếu sửa chữa, xuất/hoàn phụ tùng và cập nhật tiến độ.',
    groupId: 'aftersales',
    routePatterns: ['/management/repairs', '/management/repairs/*'],
    isAllowed: (s) => hasPerm(s, 'UC35', 'UC36', 'UC37'),
  },

  // Finance & Accounting
  {
    id: 'payments',
    to: '/management/payments',
    label: 'Thanh toán',
    accountLinkLabel: 'Đối chiếu chuyển khoản',
    description: 'Xác nhận và đối chiếu thanh toán đơn hàng thủ công.',
    groupId: 'finance',
    routePatterns: ['/management/payments', '/management/payments/*'],
    isAllowed: (s) => hasPerm(s, 'UC12'),
  },
  {
    id: 'reconciliations',
    to: '/management/reconciliations',
    label: 'Đối soát',
    description: 'Đối soát giao dịch ngân hàng với chứng từ đơn hàng.',
    groupId: 'finance',
    routePatterns: ['/management/reconciliations'],
    isAllowed: (s) => hasPerm(s, 'UC39'),
  },
  {
    id: 'refunds',
    to: '/management/refunds',
    label: 'Hoàn tiền',
    description: 'Lập yêu cầu và ghi nhận chi hoàn tiền cho đơn hủy/đổi trả.',
    groupId: 'finance',
    routePatterns: ['/management/refunds', '/management/refunds/new', '/management/refunds/*'],
    isAllowed: (s) => hasPerm(s, 'UC42'),
  },
  {
    id: 'accounting-invoices',
    to: '/management/accounting/invoices',
    label: 'Hóa đơn',
    description: 'Tra cứu và đối chiếu hóa đơn bán hàng đã phát hành/điều chỉnh.',
    groupId: 'finance',
    routePatterns: ['/management/accounting/invoices', '/management/accounting/invoices/*'],
    isAllowed: (s) => hasPerm(s, 'UC38'),
  },
  {
    id: 'invoices-new',
    to: '/management/invoices/new',
    label: 'Chứng từ',
    description: 'Phát hành hoặc điều chỉnh hóa đơn cho đơn hợp lệ.',
    groupId: 'finance',
    routePatterns: ['/management/invoices/new', '/management/invoices/*'],
    isAllowed: (s) => hasPerm(s, 'UC22'),
  },
  {
    id: 'receipt-dispositions', to: '/management/receipt-dispositions', label: 'Hàng QC bị loại',
    description: 'Đề nghị, duyệt và ghi nhận xử lý hàng nhận không đạt QC.', groupId: 'approvals',
    routePatterns: ['/management/receipt-dispositions'],
    isAllowed: (s,caps) => s.sessionScope === 'FULL' && Boolean(caps.receiptDispositionOwner||caps.receiptDispositionWarehouse),
  },
  {
    id: 'cash',
    to: '/management/cash',
    label: 'Sổ thu chi',
    description: 'Theo dõi giao dịch thu chi tiền mặt và tài khoản.',
    groupId: 'finance',
    routePatterns: ['/management/cash'],
    isAllowed: (s) => hasPerm(s, 'UC43'),
  },
  {
    id: 'expenses',
    to: '/management/expenses',
    label: 'Chi phí vận hành',
    description: 'Ghi nhận, điều chỉnh chi phí vận hành và chốt kỳ phân bổ.',
    groupId: 'finance',
    routePatterns: ['/management/expenses'],
    isAllowed: (s) => hasPerm(s, 'UC41', 'UC44', 'UC59'),
  },
  {
    id: 'debts',
    to: '/management/debts',
    label: 'Công nợ',
    description: 'Theo dõi công nợ phải trả và thanh toán theo kỳ.',
    groupId: 'finance',
    routePatterns: ['/management/debts', '/management/debts/*'],
    isAllowed: (s) => hasPerm(s, 'UC40'),
  },
  {
    id: 'purchase-closures',
    to: '/management/purchase-closures',
    label: 'Đối soát và đóng PO',
    description: 'Đối soát nhận hàng, QC và nghĩa vụ đã thanh toán trước khi đóng PO.',
    groupId: 'finance',
    routePatterns: ['/management/purchase-closures'],
    isAllowed: (s) => hasPerm(s, 'UC31', 'UC40'),
  },
  {
    id: 'receipt-debts',
    to: '/management/receipt-debts',
    label: 'Đối chiếu nợ nhập',
    description: 'Xác nhận công nợ nhà cung cấp dựa trên giá trị QC đạt.',
    groupId: 'finance',
    routePatterns: ['/management/receipt-debts'],
    isAllowed: (s) => hasPerm(s, 'UC40'),
  },
  {
    id: 'stock-count-costs',
    to: '/management/stock-count-costs',
    label: 'Giá vốn kiểm kê',
    description: 'Xác nhận giá vốn dự phòng cho hàng dư kiểm kê đạt QC.',
    groupId: 'finance',
    routePatterns: ['/management/stock-count-costs', '/management/stock-count-costs/*'],
    isAllowed: (s, caps) => s.sessionScope === 'FULL' && caps.countAccountant,
  },

  // Approvals & Executive
  {
    id: 'dashboard',
    to: '/management/dashboard',
    label: 'Tổng quan Owner',
    description: 'Tổng hợp số liệu vận hành và các đầu việc chờ quyết định.',
    groupId: 'approvals',
    routePatterns: ['/management/dashboard'],
    isAllowed: (s) => hasPerm(s, 'UC54'),
  },
  {
    id: 'purchase-approvals',
    to: '/management/purchase-approvals',
    label: 'Duyệt đơn nhập',
    description: 'Xem xét và phê duyệt đơn đặt hàng nhập thông thường.',
    groupId: 'approvals',
    routePatterns: ['/management/purchase-approvals', '/management/purchase-approvals/*'],
    isAllowed: (s) => hasPerm(s, 'UC50'),
  },
  {
    id: 'large-purchase-approvals',
    to: '/management/large-purchase-approvals',
    label: 'Duyệt đơn lớn',
    description: 'Phê duyệt đơn đặt hàng vượt hạn mức thông thường.',
    groupId: 'approvals',
    routePatterns: [
      '/management/large-purchase-approvals',
      '/management/large-purchase-approvals/*',
    ],
    isAllowed: (s) => hasPerm(s, 'UC58'),
  },
  {
    id: 'purchase-budgets',
    to: '/management/purchase-budgets',
    label: 'Ngân sách nhập',
    description: 'Cấu hình và theo dõi ngân sách mua hàng theo tháng.',
    groupId: 'approvals',
    routePatterns: ['/management/purchase-budgets'],
    isAllowed: (s) => hasPerm(s, 'UC58'),
  },
  {
    id: 'pricing',
    to: '/management/pricing',
    label: 'Duyệt giá & SKU',
    description: 'Phê duyệt giá bán, kích hoạt SKU mới và chính sách bảo hành.',
    groupId: 'approvals',
    routePatterns: ['/management/pricing', '/management/pricing/*'],
    isAllowed: (s) => hasPerm(s, 'UC55'),
  },
  {
    id: 'discount-exceptions',
    to: '/management/discount-exceptions',
    label: 'Duyệt giảm giá',
    description: 'Phê duyệt ngoại lệ giảm giá vượt ngưỡng tại quầy (POS).',
    groupId: 'approvals',
    routePatterns: ['/management/discount-exceptions', '/management/discount-exceptions/*'],
    isAllowed: (s) => hasPerm(s, 'UC56'),
  },
  {
    id: 'after-sales-exceptions',
    to: '/management/after-sales-exceptions',
    label: 'Ngoại lệ hậu mãi',
    description: 'Quyết định ngoại lệ đổi trả và bảo hành ngoài chính sách.',
    groupId: 'approvals',
    routePatterns: [
      '/management/after-sales-exceptions',
      '/management/after-sales-exceptions/*',
    ],
    isAllowed: (s) => hasPerm(s, 'UC57'),
  },
  {
    id: 'stock-count-approvals',
    to: '/management/stock-count-approvals',
    label: 'Duyệt kiểm kê',
    description: 'Phê duyệt và áp dụng điều chỉnh kiểm kê kho độc lập.',
    groupId: 'approvals',
    routePatterns: ['/management/stock-count-approvals', '/management/stock-count-approvals/*'],
    isAllowed: (s, caps) => s.sessionScope === 'FULL' && caps.countOwner,
  },

  // Reports
  {
    id: 'profit-report',
    to: '/management/reports/profit',
    label: 'Báo cáo lợi nhuận',
    description: 'Phân tích doanh thu thuần, giá vốn, chi phí vận hành và lợi nhuận.',
    groupId: 'reports',
    routePatterns: ['/management/reports/profit'],
    isAllowed: (s) => hasPerm(s, 'UC59'),
  },
  {
    id: 'revenue-report',
    to: '/management/revenue-report',
    label: 'Báo cáo doanh thu',
    description: 'Theo dõi doanh thu ghi nhận theo kênh bán và dòng tiền thực thu.',
    groupId: 'reports',
    routePatterns: ['/management/revenue-report'],
    isAllowed: (s) => hasPerm(s, 'UC52'),
  },
  {
    id: 'finance-report',
    to: '/management/finance-report',
    label: 'Tài chính nội bộ',
    description: 'Tổng hợp doanh thu, công nợ hiện hành và phân bổ chi phí.',
    groupId: 'reports',
    routePatterns: ['/management/finance-report'],
    isAllowed: (s) => hasPerm(s, 'UC44'),
  },
  {
    id: 'inventory-report',
    to: '/management/inventory-report',
    label: 'Báo cáo tồn kho',
    description: 'Đối chiếu tồn kho thực tế, giữ hàng, cách ly và biến động kỳ.',
    groupId: 'reports',
    routePatterns: ['/management/inventory-report', '/management/inventory-report/*'],
    isAllowed: (s) => hasPerm(s, 'UC53'),
  },

  // HR & Administration
  {
    id: 'employees',
    to: '/management/employees',
    label: 'Nhân viên',
    description: 'Quản lý mã nhân viên, bộ phận và trạng thái công tác.',
    groupId: 'admin',
    routePatterns: ['/management/employees', '/management/employees/*'],
    isAllowed: (s) => hasPerm(s, 'UC46'),
  },
  {
    id: 'staff-account-requests',
    to: '/management/staff-account-requests',
    label: 'Đề xuất tài khoản',
    accountLinkLabel: 'Đề xuất và duyệt tài khoản đặc quyền',
    description: 'Đề xuất, phê duyệt độc lập và kích hoạt tài khoản đặc quyền.',
    groupId: 'admin',
    routePatterns: [
      '/management/staff-account-requests',
      '/management/staff-account-requests/new',
    ],
    isAllowed: (s, caps) =>
      s.sessionScope === 'FULL' && (caps.staffOwner || s.permissions.includes('UC60')),
  },
  {
    id: 'users-new',
    to: '/management/users/new',
    label: 'Tạo nhân sự',
    accountLinkLabel: 'Tạo tài khoản nhân sự',
    description: 'Cấp tài khoản đăng nhập cho nhân viên tác nghiệp thông thường.',
    groupId: 'admin',
    routePatterns: ['/management/users/new'],
    isAllowed: (s) => hasPerm(s, 'UC60'),
  },
  {
    id: 'users',
    to: '/management/users',
    label: 'Tài khoản',
    accountLinkLabel: 'Quản lý trạng thái tài khoản',
    description: 'Khóa/mở khóa tài khoản nhân viên và đặt lại mật khẩu.',
    groupId: 'admin',
    end: true,
    routePatterns: ['/management/users', '/management/users/*'],
    isAllowed: (s) => hasPerm(s, 'UC62'),
  },
  {
    id: 'rbac-changes',
    to: '/management/rbac-changes',
    label: 'Thay đổi phân quyền',
    accountLinkLabel: 'Đề xuất, duyệt và áp dụng quyền',
    description: 'Đề xuất, duyệt và áp dụng thay đổi quyền vai trò.',
    groupId: 'admin',
    routePatterns: ['/management/rbac-changes'],
    isAllowed: (s) => hasPerm(s, 'UC61'),
  },
  {
    id: 'rbac',
    to: '/management/rbac',
    label: 'Vai trò và phân quyền',
    accountLinkLabel: 'Tra cứu vai trò và quyền',
    description: 'Xem cấu hình quyền kế thừa và quyền trực tiếp từng vai trò.',
    groupId: 'admin',
    routePatterns: ['/management/rbac'],
    isAllowed: (s) => hasPerm(s, 'UC61'),
  },
  {
    id: 'audit-logs',
    to: '/management/audit-logs',
    label: 'Nhật ký hệ thống',
    accountLinkLabel: 'Xem nhật ký hệ thống',
    description: 'Tra cứu metadata nhật ký thao tác hệ thống theo bộ lọc.',
    groupId: 'admin',
    routePatterns: ['/management/audit-logs'],
    isAllowed: (s) => hasPerm(s, 'UC64'),
  },
];

const CUSTOMER_PERMISSION_CODES = new Set([
  'UC09',
  'UC10',
  'UC11',
  'UC13',
  'UC14',
  'UC15',
  'UC16',
  'UC17',
  'UC18',
  'UC19',
]);

const STAFF_MANAGEMENT_PERMISSION_CODES = new Set([
  'UC12',
  ...Array.from({ length: 45 }, (_, idx) => `UC${idx + 20}`),
]);

export function hasCustomerPortalPermissions(session: AuthSession | null | undefined): boolean {
  if (!session) return false;
  return session.permissions.some((code) => CUSTOMER_PERMISSION_CODES.has(code));
}

export function hasCandidateStaffPermissions(session: AuthSession | null | undefined): boolean {
  if (!session || session.sessionScope !== 'FULL') return false;
  return session.permissions.some((code) => STAFF_MANAGEMENT_PERMISSION_CODES.has(code));
}

export function hasAnyStaffWorkspaceAccess(
  session: AuthSession | null | undefined,
  caps: StaffCapabilities = EMPTY_STAFF_CAPABILITIES,
): boolean {
  if (!session || session.sessionScope !== 'FULL') return false;
  return MANAGEMENT_ITEMS.some((item) => item.isAllowed(session, caps));
}

export interface VisibleManagementGroup {
  meta: ManagementGroupMeta;
  items: ManagementNavItem[];
}

export function getVisibleManagementGroups(
  session: AuthSession,
  caps: StaffCapabilities,
): VisibleManagementGroup[] {
  const visible = MANAGEMENT_ITEMS.filter((item) => item.isAllowed(session, caps));
  const groups: VisibleManagementGroup[] = [];

  for (const meta of MANAGEMENT_GROUPS) {
    // Owner without UC61/UC60 Admin role sees staff-account approvals under Phê duyệt instead of Quản trị.
    const items = visible.filter((item) => {
      if (item.id === 'staff-account-requests') {
        const ownerOnly = caps.staffOwner && !session.permissions.includes('UC60');
        return ownerOnly ? meta.id === 'approvals' : meta.id === 'admin';
      }
      return item.groupId === meta.id;
    });
    if (items.length > 0) {
      groups.push({ meta, items });
    }
  }
  return groups;
}

export function getServerCapabilityLabels(
  session: AuthSession,
  caps: StaffCapabilities,
): string[] {
  if (session.sessionScope !== 'FULL') {
    return ['Phiên giới hạn (bắt buộc đổi mật khẩu)'];
  }
  const labels: string[] = [];
  const groups = getVisibleManagementGroups(session, caps);
  for (const group of groups) {
    labels.push(group.meta.title);
  }
  if (caps.staffOwner) {
    labels.push('Quyền Owner duyệt đề xuất tài khoản');
  }
  if (caps.countOwner) {
    labels.push('Quyền Owner duyệt kiểm kê kho');
  }
  if (caps.countAccountant) {
    labels.push('Quyền Kế toán xác nhận giá vốn kiểm kê');
  }
  if (hasCustomerPortalPermissions(session)) {
    labels.push('Tài khoản mua hàng cá nhân');
  }
  return Array.from(new Set(labels));
}

function extractSettlementError(result: PromiseSettledResult<unknown>): unknown {
  if (result.status !== 'rejected') return null;
  const reason: unknown = result.reason;
  if (reason instanceof ApiRequestError && (reason.status === 403 || reason.status === 404)) {
    return null;
  }
  return reason;
}

export async function fetchStaffCapabilities(session: AuthSession): Promise<StaffCapabilities> {
  if (session.sessionScope !== 'FULL') {
    return EMPTY_STAFF_CAPABILITIES;
  }
  const [countResult, staffResult,dispositionResult] = await Promise.allSettled([
    countOwnerAccess(),
    staffApprovalAccess(),
    requestJson<{canPropose:boolean;canDecide:boolean}>('/receipt-dispositions/access'),
  ]);

  const countFatal = extractSettlementError(countResult);
  if (countFatal) throw countFatal;
  const staffFatal = extractSettlementError(staffResult);
  if (staffFatal) throw staffFatal;
  const dispositionFatal=extractSettlementError(dispositionResult);
  if(dispositionFatal)throw dispositionFatal;

  const countAccess = countResult.status === 'fulfilled' ? countResult.value : null;
  const staffAccess = staffResult.status === 'fulfilled' ? staffResult.value : null;
  const dispositionAccess=dispositionResult.status==='fulfilled'?dispositionResult.value:null;

  return {
    staffOwner: Boolean(staffAccess?.canDecide),
    staffProposer: Boolean(staffAccess?.canPropose),
    countOwner: Boolean(countAccess?.canDecide),
    countAccountant: Boolean(countAccess?.canConfirmCost),
    receiptDispositionOwner:Boolean(dispositionAccess?.canDecide),
    receiptDispositionWarehouse:Boolean(dispositionAccess?.canPropose),
  };
}

function matchPattern(pattern: string, pathname: string): boolean {
  if (pattern === pathname) return true;
  if (pattern.endsWith('/*')) {
    const prefix = pattern.slice(0, -2);
    return pathname === prefix || pathname.startsWith(`${prefix}/`);
  }
  if (pattern.endsWith('/:id')) {
    const prefix = pattern.slice(0, -4);
    return pathname.startsWith(`${prefix}/`) && pathname.slice(prefix.length + 1).length > 0;
  }
  return false;
}

export function findManagementItemForPath(pathname: string): ManagementNavItem | null {
  const exact = MANAGEMENT_ITEMS.find((item) => item.to === pathname);
  if (exact) return exact;
  return (
    MANAGEMENT_ITEMS.find((item) =>
      item.routePatterns.some((pattern) => matchPattern(pattern, pathname)),
    ) ?? null
  );
}

export function canAccessAppPath(
  rawPath: string | null,
  session: AuthSession,
  caps: StaffCapabilities,
): boolean {
  if (!rawPath) return false;
  let pathname = rawPath;
  try {
    pathname = new URL(rawPath, 'https://ecobike.local').pathname;
  } catch {
    return false;
  }

  if (session.sessionScope === 'PASSWORD_CHANGE_ONLY') {
    return pathname === '/change-password';
  }

  if (pathname === '/account') {
    return true;
  }
  if (pathname === '/change-password') {
    return session.permissions.includes('UC03');
  }
  if (pathname === '/account/profile') {
    return session.permissions.includes('UC09');
  }
  if (pathname === '/account/orders' || pathname.startsWith('/account/orders/')) {
    return session.permissions.includes('UC16');
  }

  if (pathname === '/management' || pathname === '/management/') {
    return hasAnyStaffWorkspaceAccess(session, caps);
  }
  if (pathname.startsWith('/management/')) {
    const matched = findManagementItemForPath(pathname);
    return matched ? matched.isAllowed(session, caps) : false;
  }

  return true;
}

export function resolvePostLoginDestination(
  session: AuthSession,
  caps: StaffCapabilities,
  redirectTarget: string | null,
): string {
  if (session.sessionScope === 'PASSWORD_CHANGE_ONLY') {
    return '/change-password';
  }

  if (redirectTarget && canAccessAppPath(redirectTarget, session, caps)) {
    return redirectTarget;
  }

  const visibleItems = MANAGEMENT_ITEMS.filter((item) => item.isAllowed(session, caps));
  const hasStaff = visibleItems.length > 0;
  const hasCustomer = hasCustomerPortalPermissions(session);

  if (hasStaff && hasCustomer) {
    return '/account';
  }

  if (hasStaff) {
    if (visibleItems.length === 1) {
      return visibleItems[0].to;
    }
    return '/management';
  }

  return '/account';
}

export interface BreadcrumbSegment {
  label: string;
  to?: string;
}

export function resolveManagementBreadcrumb(
  pathname: string,
  session: AuthSession,
  caps: StaffCapabilities,
): BreadcrumbSegment[] {
  const segments: BreadcrumbSegment[] = [
    { label: 'Khu vực làm việc', to: '/management' },
  ];
  if (pathname === '/management' || pathname === '/management/') {
    return segments;
  }
  const matched = findManagementItemForPath(pathname);
  if (!matched) {
    segments.push({ label: 'Không tìm thấy trang' });
    return segments;
  }

  const ownerOnlyStaffApproval =
    matched.id === 'staff-account-requests' &&
    caps.staffOwner &&
    !session.permissions.includes('UC60');
  const effectiveGroupId = ownerOnlyStaffApproval ? 'approvals' : matched.groupId;
  const group = MANAGEMENT_GROUPS.find((g) => g.id === effectiveGroupId);
  if (group) {
    segments.push({ label: group.title, to: '/management' });
  }
  segments.push({
    label: matched.label,
    to: pathname === matched.to ? undefined : matched.to,
  });
  if (pathname !== matched.to) {
    if (pathname.endsWith('/new')) {
      segments.push({ label: 'Tạo mới' });
    } else if (pathname.endsWith('/notifications')) {
      segments.push({ label: 'Lịch sử thông báo' });
    } else {
      segments.push({ label: 'Chi tiết' });
    }
  }
  return segments;
}
