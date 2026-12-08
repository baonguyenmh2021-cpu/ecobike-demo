import {ReportingModule} from './modules/reporting/reporting.module';
import {DashboardModule} from './modules/dashboard/dashboard.module';
import {EmployeesModule} from './modules/employees/employees.module';
import {UsersModule} from './modules/users/users.module';
import {AuditModule} from './modules/audit/audit.module';
import {StockCountsModule} from './modules/stock-counts/stock-counts.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule } from './modules/health/health.module';
import { AuthModule } from './modules/auth/auth.module';
import { CatalogReferenceModule } from './modules/catalog-reference.module';
import { ProductsModule } from './modules/products/products.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { CustomersModule } from './modules/customers/customers.module';
import { CartsModule } from './modules/carts/carts.module';
import { OrdersModule } from './modules/orders/orders.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { InvoicesModule } from './modules/invoices/invoices.module';
import { DebtsModule } from './modules/debts/debts.module';
import { CashModule } from './modules/cash/cash.module';
import { ShippingModule } from './modules/shipping/shipping.module';
import { ReconciliationModule } from './modules/reconciliation/reconciliation.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { GoodsReceiptsModule } from './modules/goods-receipts/goods-receipts.module';
import { SuppliersModule } from './modules/suppliers/suppliers.module';
import {PricingModule} from './modules/pricing/pricing.module';
import {PromotionsModule} from './modules/promotions/promotions.module';
import {RbacReviewModule} from './modules/rbac/rbac-review.module';
import {ReturnsModule} from './modules/returns/returns.module';
import {WarrantiesModule} from './modules/warranties/warranties.module';
import {RepairsModule} from './modules/repairs/repairs.module';
import {ExpensesModule} from './modules/expenses/expenses.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    HealthModule,
    AuthModule,
    CatalogReferenceModule,
    ProductsModule,
    NotificationsModule,
    CustomersModule,
    CartsModule,
    OrdersModule,
    ReturnsModule,
    WarrantiesModule,
    RepairsModule,
    FeedbackModule,
    InventoryModule,
    PaymentsModule,
    InvoicesModule,
    DebtsModule,
    CashModule,
    ShippingModule,
    ReconciliationModule,
    ProcurementModule,
    GoodsReceiptsModule,
    SuppliersModule,
    PricingModule,
    PromotionsModule,
    StockCountsModule,
    ReportingModule,
    ExpensesModule,
    DashboardModule,
    EmployeesModule,
    UsersModule,
    AuditModule,
    RbacReviewModule,
  ],
})
export class AppModule {}
