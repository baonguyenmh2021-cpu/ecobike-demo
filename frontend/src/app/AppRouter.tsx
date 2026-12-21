import { createBrowserRouter, RouterProvider, Route, Routes } from 'react-router-dom';
import {lazy,Suspense,type ReactNode} from 'react';
import SystemCheckPage from '../features/health/SystemCheckPage';
import LoginPage from '../features/auth/LoginPage';
import AccountPage from '../features/auth/AccountPage';
import ChangePasswordPage from '../features/auth/ChangePasswordPage';
import ProductListPage from '../features/products/ProductListPage';
import ProductDetailPage from '../features/products/ProductDetailPage';
import StoreHomePage from '../features/products/StoreHomePage';
import ContactPage from '../features/contact/ContactPage';
import StoreFooter from '../features/contact/StoreFooter';
import RegisterPage from '../features/auth/RegisterPage';
import VerifyAccountPage from '../features/auth/VerifyAccountPage';
import ForgotPasswordPage from '../features/auth/ForgotPasswordPage';
import ResetPasswordPage from '../features/auth/ResetPasswordPage';
import ProfilePage from '../features/customers/ProfilePage';
import StoreNotFoundPage from '../features/health/StoreNotFoundPage';
import ManagementLayout from '../features/management/ManagementLayout';
import ManagementNotFoundPage from '../features/management/ManagementNotFoundPage';
import ManagementWorkspacePage from '../features/management/ManagementWorkspacePage';
import StaffCustomersPage from '../features/customers/StaffCustomersPage';
import StaffCustomerDetailPage from '../features/customers/StaffCustomerDetailPage';
import CartPage from '../features/cart/CartPage';
const GuestCartTransferPage=lazy(()=>import('../features/cart/GuestCartTransferPage'));
import CheckoutPage from '../features/checkout/CheckoutPage';
import TrackOrderPage from '../features/orders/TrackOrderPage';
import OrderHistoryPage from '../features/orders/OrderHistoryPage';
import AccountOrderDetailPage from '../features/orders/AccountOrderDetailPage';
import { SessionProvider } from '../features/auth/session-context';
import FeedbackPage from '../features/feedback/FeedbackPage';
import StaffFeedbackPage from '../features/feedback/StaffFeedbackPage';
import StaffFeedbackDetailPage from '../features/feedback/StaffFeedbackDetailPage';
import CustomerFeedbackDetailPage from '../features/feedback/CustomerFeedbackDetailPage';
import StaffOrdersPage from '../features/orders/StaffOrdersPage';
import StaffOrderDetailPage from '../features/orders/StaffOrderDetailPage';
import InventoryReservationsPage from '../features/inventory/InventoryReservationsPage';
import InventoryReservationDetailPage from '../features/inventory/InventoryReservationDetailPage';
import StaffPaymentsPage from '../features/payments/StaffPaymentsPage';
import StaffPaymentDetailPage from '../features/payments/StaffPaymentDetailPage';
import StaffRefundsPage from '../features/refunds/StaffRefundsPage';
import StaffRefundDetailPage from '../features/refunds/StaffRefundDetailPage';
import NewRefundPage from '../features/refunds/NewRefundPage';
import IssueInvoicePage from '../features/invoices/IssueInvoicePage';
import InvoiceDetailPage from '../features/invoices/InvoiceDetailPage';
import ReconciliationPage from '../features/reconciliation/ReconciliationPage';
import DebtsPage from '../features/debts/DebtsPage';
import DebtDetailPage from '../features/debts/DebtDetailPage';
import CashPage from '../features/cash/CashPage';
import AccountingInvoicesPage from '../features/invoices/AccountingInvoicesPage';
import ShipmentsPage from '../features/shipping/ShipmentsPage';
import InventoryAlertsPage from '../features/inventory/InventoryAlertsPage';
import StockNotificationsPage from '../features/inventory/StockNotificationsPage';
import PurchaseOrdersPage from '../features/procurement/PurchaseOrdersPage';
import NewPurchaseOrderPage from '../features/procurement/NewPurchaseOrderPage';
import EditPurchaseOrderPage from '../features/procurement/EditPurchaseOrderPage';
import PurchaseOrderDetailPage from '../features/procurement/PurchaseOrderDetailPage';
import PurchaseApprovalsPage from '../features/approvals/PurchaseApprovalsPage';
import PurchaseApprovalDetailPage from '../features/approvals/PurchaseApprovalDetailPage';
import PurchaseBudgetPage from '../features/approvals/PurchaseBudgetPage';
import GoodsReceiptsPage from '../features/goods-receipts/GoodsReceiptsPage';
import ReceiptDetailPage from '../features/goods-receipts/ReceiptDetailPage';
import ReceiptDebtPage from '../features/debts/ReceiptDebtPage';
import SuppliersPage from '../features/suppliers/SuppliersPage';
const EmployeesPage=lazy(()=>import('../features/employees/EmployeesPage'));
const EmployeeDetailPage=lazy(()=>import('../features/employees/EmployeeDetailPage'));
const UsersPage=lazy(()=>import('../features/users/UsersPage'));
const StaffRequestsPage=lazy(()=>import('../features/users/StaffRequestsPage'));
const NewStaffAccountPage=lazy(()=>import('../features/users/NewStaffAccountPage'));
const UserDetailPage=lazy(()=>import('../features/users/UserDetailPage'));
const AuditPage=lazy(()=>import('../features/audit/AuditPage'));
const RbacReviewPage=lazy(()=>import('../features/rbac/RbacReviewPage'));
const RbacChangesPage=lazy(()=>import('../features/rbac/RbacChangesPage'));
import SupplierDetailPage from '../features/suppliers/SupplierDetailPage';
const InventoryReportPage=lazy(()=>import('../features/reporting/InventoryReportPage'));
const RevenueReportPage=lazy(()=>import('../features/reporting/RevenueReportPage'));
const FinanceReportPage=lazy(()=>import('../features/reporting/FinanceReportPage'));
const StockCountCostsPage=lazy(()=>import('../features/stock-counts/StockCountCostsPage'));
const StockCountApprovalsPage=lazy(()=>import('../features/stock-counts/StockCountApprovalsPage'));
const StockCountApprovalDetailPage=lazy(()=>import('../features/stock-counts/StockCountApprovalDetailPage'));
const StockCountsPage=lazy(()=>import('../features/stock-counts/StockCountsPage'));
const NewStockCountPage=lazy(()=>import('../features/stock-counts/NewStockCountPage'));
const StockCountDetailPage=lazy(()=>import('../features/stock-counts/StockCountDetailPage'));
const PricingPage=lazy(()=>import('../features/pricing/PricingPage'));
const PricingDetailPage=lazy(()=>import('../features/pricing/PricingDetailPage'));
const ProductDraftsPage=lazy(()=>import('../features/product-drafts/ProductDraftsPage'));
const ProductDraftDetailPage=lazy(()=>import('../features/product-drafts/ProductDraftDetailPage'));
const PromotionsPage=lazy(()=>import('../features/promotions/PromotionsPage'));
const PromotionDetailPage=lazy(()=>import('../features/promotions/PromotionDetailPage'));
const PromotionQuotePage=lazy(()=>import('../features/promotions/PromotionQuotePage'));
const PosPage=lazy(()=>import('../features/orders/PosPage'));
const DiscountExceptionsPage=lazy(()=>import('../features/approvals/DiscountExceptionsPage'));
const DiscountExceptionDetailPage=lazy(()=>import('../features/approvals/DiscountExceptionDetailPage'));
const CustomerReturnPage=lazy(()=>import('../features/returns/CustomerReturnPage'));
const StaffReturnsPage=lazy(()=>import('../features/returns/StaffReturnsPage'));
const StaffReturnDetailPage=lazy(()=>import('../features/returns/StaffReturnDetailPage'));
const WarrantyLookupPage=lazy(()=>import('../features/warranties/WarrantyLookupPage'));
const CustomerWarrantyRequestPage=lazy(()=>import('../features/warranties/CustomerWarrantyRequestPage'));
const StaffWarrantyRequestsPage=lazy(()=>import('../features/warranties/StaffWarrantyRequestsPage'));
const StaffWarrantyDetailPage=lazy(()=>import('../features/warranties/StaffWarrantyDetailPage'));
const AfterSalesExceptionsPage=lazy(()=>import('../features/approvals/AfterSalesExceptionsPage'));
const AfterSalesExceptionDetailPage=lazy(()=>import('../features/approvals/AfterSalesExceptionDetailPage'));
const StaffRepairsPage=lazy(()=>import('../features/repairs/StaffRepairsPage'));
const StaffRepairDetailPage=lazy(()=>import('../features/repairs/StaffRepairDetailPage'));
const OwnerDashboardPage=lazy(()=>import('../features/dashboard/OwnerDashboardPage'));
const ProfitReportPage=lazy(()=>import('../features/reporting/ProfitReportPage'));
const ReceiptDispositionPage=lazy(()=>import('../features/goods-receipts/ReceiptDispositionPage'));
const PurchaseClosurePage=lazy(()=>import('../features/procurement/PurchaseClosurePage'));
const ExpensesPage=lazy(()=>import('../features/expenses/ExpensesPage'));
function DraftScreen({children}:{children:ReactNode}){return <Suspense fallback={<main className="management-main"><p role="status">Đang tải giao diện quản lý…</p></main>}>{children}</Suspense>}

function ApplicationRoutes() {
  return <>
    <SessionProvider>
    <Routes>
      <Route path="/" element={<StoreHomePage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/system-check" element={<SystemCheckPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/verify-account" element={<VerifyAccountPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/account" element={<AccountPage />} />
      <Route path="/account/profile" element={<ProfilePage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route path="/products" element={<ProductListPage />} />
      <Route path="/products/:sku" element={<ProductDetailPage />} />
      <Route path="/cart" element={<CartPage />} />
      <Route path="/cart/guest-transfer" element={<GuestCartTransferPage />} />
      <Route path="/checkout" element={<CheckoutPage />} />
      <Route path="/track-order" element={<TrackOrderPage />} />
      <Route path="/account/orders" element={<OrderHistoryPage />} />
      <Route path="/account/orders/:code" element={<AccountOrderDetailPage />} />
      <Route path="/feedback/new" element={<FeedbackPage />} />
      <Route path="/feedback/:id" element={<CustomerFeedbackDetailPage />} />
      <Route path="/returns/new" element={<Suspense fallback={<main className="store-main"><p role="status">Đang tải…</p></main>}><CustomerReturnPage /></Suspense>} />
      <Route path="/warranty/lookup" element={<Suspense fallback={<main className="store-main"><p role="status">Đang tải…</p></main>}><WarrantyLookupPage /></Suspense>} />
      <Route path="/warranty/request" element={<Suspense fallback={<main className="store-main"><p role="status">Đang tải…</p></main>}><CustomerWarrantyRequestPage /></Suspense>} />
      <Route path="/management" element={<ManagementLayout />}>
        <Route index element={<ManagementWorkspacePage />} />
        <Route path="customers" element={<StaffCustomersPage />} />
        <Route path="customers/:id" element={<StaffCustomerDetailPage />} />
        <Route path="feedback" element={<StaffFeedbackPage />} />
        <Route path="feedback/:id" element={<StaffFeedbackDetailPage />} />
        <Route path="orders" element={<StaffOrdersPage />} />
        <Route path="orders/:id" element={<StaffOrderDetailPage />} />
        <Route path="stock-count-approvals" element={<DraftScreen><StockCountApprovalsPage/></DraftScreen>} />
        <Route path="stock-count-approvals/:id" element={<DraftScreen><StockCountApprovalDetailPage/></DraftScreen>} />
        <Route path="stock-count-costs" element={<DraftScreen><StockCountCostsPage/></DraftScreen>} />
        <Route path="stock-count-costs/:id" element={<DraftScreen><StockCountCostsPage/></DraftScreen>} />
        <Route path="receipt-dispositions" element={<DraftScreen><ReceiptDispositionPage/></DraftScreen>} />
        <Route path="purchase-closures" element={<DraftScreen><PurchaseClosurePage/></DraftScreen>} />
        <Route path="inventory-report" element={<DraftScreen><InventoryReportPage/></DraftScreen>} />
        <Route path="revenue-report" element={<DraftScreen><RevenueReportPage/></DraftScreen>} />
        <Route path="finance-report" element={<DraftScreen><FinanceReportPage/></DraftScreen>} />
        <Route path="dashboard" element={<DraftScreen><OwnerDashboardPage/></DraftScreen>} />
        <Route path="reports/profit" element={<DraftScreen><ProfitReportPage/></DraftScreen>} />
        <Route path="expenses" element={<DraftScreen><ExpensesPage/></DraftScreen>} />
        <Route path="inventory-report/:id" element={<DraftScreen><InventoryReportPage/></DraftScreen>} />
        <Route path="stock-counts" element={<DraftScreen><StockCountsPage/></DraftScreen>} />
        <Route path="stock-counts/new" element={<DraftScreen><NewStockCountPage/></DraftScreen>} />
        <Route path="stock-counts/:id" element={<DraftScreen><StockCountDetailPage/></DraftScreen>} />
        <Route path="inventory/reservations" element={<InventoryReservationsPage />} />
        <Route path="inventory/alerts" element={<InventoryAlertsPage />} />
        <Route path="inventory/alerts/notifications" element={<StockNotificationsPage />} />
        <Route path="purchase-orders" element={<PurchaseOrdersPage />} />
        <Route path="purchase-orders/new" element={<NewPurchaseOrderPage />} />
        <Route path="purchase-orders/:id/edit" element={<EditPurchaseOrderPage />} />
        <Route path="purchase-orders/:id" element={<PurchaseOrderDetailPage />} />
        <Route path="goods-receipts" element={<GoodsReceiptsPage />} />
        <Route path="goods-receipts/:id" element={<ReceiptDetailPage />} />
        <Route path="purchase-approvals" element={<PurchaseApprovalsPage />} />
        <Route path="purchase-approvals/:id" element={<PurchaseApprovalDetailPage />} />
        <Route path="large-purchase-approvals" element={<PurchaseApprovalsPage large />} />
        <Route path="large-purchase-approvals/:id" element={<PurchaseApprovalDetailPage large />} />
        <Route path="purchase-budgets" element={<PurchaseBudgetPage />} />
        <Route path="inventory/reservations/:id" element={<InventoryReservationDetailPage />} />
        <Route path="payments" element={<StaffPaymentsPage />} />
        <Route path="payments/:id" element={<StaffPaymentDetailPage />} />
        <Route path="refunds" element={<StaffRefundsPage />} />
        <Route path="refunds/new" element={<NewRefundPage />} />
        <Route path="refunds/:id" element={<StaffRefundDetailPage />} />
        <Route path="invoices/new" element={<IssueInvoicePage />} />
        <Route path="invoices/:id" element={<InvoiceDetailPage />} />
        <Route path="reconciliations" element={<ReconciliationPage />} />
        <Route path="debts" element={<DebtsPage />} />
        <Route path="debts/:id" element={<DebtDetailPage />} />
        <Route path="receipt-debts" element={<ReceiptDebtPage />} />
        <Route path="suppliers" element={<SuppliersPage />} />
        <Route path="employees" element={<DraftScreen><EmployeesPage /></DraftScreen>} />
        <Route path="employees/:id" element={<DraftScreen><EmployeeDetailPage /></DraftScreen>} />
        <Route path="users" element={<DraftScreen><UsersPage /></DraftScreen>} />
        <Route path="staff-account-requests" element={<DraftScreen><StaffRequestsPage /></DraftScreen>} />
        <Route path="staff-account-requests/new" element={<DraftScreen><NewStaffAccountPage privileged /></DraftScreen>} />
        <Route path="users/new" element={<DraftScreen><NewStaffAccountPage /></DraftScreen>} />
        <Route path="users/:id" element={<DraftScreen><UserDetailPage /></DraftScreen>} />
        <Route path="rbac-changes" element={<DraftScreen><RbacChangesPage /></DraftScreen>} />
        <Route path="rbac" element={<DraftScreen><RbacReviewPage /></DraftScreen>} />
        <Route path="audit-logs" element={<DraftScreen><AuditPage /></DraftScreen>} />
        <Route path="suppliers/:id" element={<SupplierDetailPage />} />
        <Route path="pricing" element={<Suspense fallback={<p role="status">Đang tải đề xuất giá…</p>}><PricingPage/></Suspense>} />
        <Route path="pricing/:id" element={<Suspense fallback={<p role="status">Đang tải gói đề xuất…</p>}><PricingDetailPage/></Suspense>} />
        <Route path="products" element={<DraftScreen><ProductDraftsPage/></DraftScreen>} />
        <Route path="products/new" element={<DraftScreen><ProductDraftsPage create/></DraftScreen>} />
        <Route path="products/:id" element={<DraftScreen><ProductDraftDetailPage/></DraftScreen>} />
        <Route path="cash" element={<CashPage />} />
        <Route path="accounting/invoices" element={<AccountingInvoicesPage />} />
        <Route path="shipments" element={<ShipmentsPage />} />
        <Route path="promotions" element={<DraftScreen><PromotionsPage /></DraftScreen>} />
        <Route path="promotions/new" element={<DraftScreen><PromotionsPage create /></DraftScreen>} />
        <Route path="promotions/quote" element={<DraftScreen><PromotionQuotePage /></DraftScreen>} />
        <Route path="promotions/:id" element={<DraftScreen><PromotionDetailPage /></DraftScreen>} />
        <Route path="pos" element={<DraftScreen><PosPage /></DraftScreen>} />
        <Route path="discount-exceptions" element={<DraftScreen><DiscountExceptionsPage /></DraftScreen>} />
        <Route path="discount-exceptions/:id" element={<DraftScreen><DiscountExceptionDetailPage /></DraftScreen>} />
        <Route path="returns" element={<DraftScreen><StaffReturnsPage /></DraftScreen>} />
        <Route path="returns/:id" element={<DraftScreen><StaffReturnDetailPage /></DraftScreen>} />
        <Route path="warranties" element={<DraftScreen><StaffWarrantyRequestsPage /></DraftScreen>} />
        <Route path="warranties/:id" element={<DraftScreen><StaffWarrantyDetailPage /></DraftScreen>} />
        <Route path="after-sales-exceptions" element={<DraftScreen><AfterSalesExceptionsPage /></DraftScreen>} />
        <Route path="after-sales-exceptions/:id" element={<DraftScreen><AfterSalesExceptionDetailPage /></DraftScreen>} />
        <Route path="repairs" element={<DraftScreen><StaffRepairsPage /></DraftScreen>} />
        <Route path="repairs/:id" element={<DraftScreen><StaffRepairDetailPage /></DraftScreen>} />
        <Route path="accounting/invoices/:id" element={<InvoiceDetailPage accounting />} />
        <Route path="*" element={<ManagementNotFoundPage />} />
      </Route>
      <Route path="*" element={<StoreNotFoundPage />} />
    </Routes>
    <StoreFooter />
    </SessionProvider>
  </>;
}

// Keep the existing route tree/layouts; a data router supplies the native SPA
// navigation blocker used by the POS unsaved-draft guard (including history).
const router = createBrowserRouter([{path:'*',element:<ApplicationRoutes/>,errorElement:<main className="management-main"><h1>Không thể mở trang</h1><p>Vui lòng tải lại trang để thử lại.</p><button onClick={()=>window.location.reload()}>Tải lại trang</button></main>}]);
export default function AppRouter(){return <RouterProvider router={router}/>;}
