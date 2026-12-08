const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');

const { Workbook } = require('exceljs');
const { PermissionGuard } = require('../dist/modules/auth/permission.guard');
const { REQUIRED_PERMISSIONS } = require('../dist/modules/auth/permissions.decorator');
const { ExpensesController } = require('../dist/modules/expenses/expenses.controller');
const { parseExpensePeriodMonth } = require('../dist/modules/expenses/expenses.service');
const {
  allocateSignedAmount,
  enumerateVietnamMonths,
  monthDateBounds,
} = require('../dist/modules/reporting/expense-read.service');
const { financeReportQuery } = require('../dist/modules/reporting/finance-report.query');
const {
  financeExportSections,
  ReportExportService,
  renderWorkbook,
} = require('../dist/modules/reporting/report-export.service');
const {
  ProfitExportService,
} = require('../dist/modules/reporting/profit-export.service');

test('expenses write routes require UC41 while read routes defer to concrete role/permission checks', () => {
  for (const methodName of ['confirmExpense', 'adjustExpense', 'closePeriod']) {
    const perms = Reflect.getMetadata(
      REQUIRED_PERMISSIONS,
      ExpensesController.prototype[methodName],
    );
    assert.deepEqual(perms, ['UC41']);
    const guard = new PermissionGuard({ getAllAndOverride: () => perms });
    assert.throws(
      () =>
        guard.canActivate({
          getHandler() {},
          getClass() {},
          switchToHttp: () => ({
            getRequest: () => ({ auth: { permissions: ['UC44', 'UC52', 'UC59'] } }),
          }),
        }),
      (err) => err.getStatus() === 403,
    );
  }
});

test('parseExpensePeriodMonth, month enumeration and date bounds handle cross-year periods accurately', () => {
  assert.equal(parseExpensePeriodMonth('2026-12'), '2026-12');
  for (const bad of ['', '2026-00', '2026-13', '2026-1', '2026-12-01', 'invalid']) {
    assert.throws(() => parseExpensePeriodMonth(bad), (err) => err.getStatus() === 400);
  }

  assert.deepEqual(enumerateVietnamMonths('2025-11-15', '2026-02-01'), [
    '2025-11',
    '2025-12',
    '2026-01',
  ]);
  assert.deepEqual(enumerateVietnamMonths('2026-12-01', '2026-12-10'), ['2026-12']);
  assert.deepEqual(monthDateBounds('2026-12'), {
    start: '2026-12-01',
    nextStart: '2027-01-01',
  });
});

test('allocateSignedAmount uses half-up ONLINE + POS residual for both positive and negative SHARED lines and preserves UNALLOCATED on zero weights', () => {
  const posSplit = allocateSignedAmount(10001n, 'SHARED', 10000n, 10000n);
  assert.deepEqual(posSplit, {
    onlineCents: 5001n,
    posCents: 5000n,
    unallocatedCents: 0n,
    status: 'PROVISIONAL',
  });

  const negSplit = allocateSignedAmount(-10001n, 'SHARED', 10000n, 10000n);
  assert.deepEqual(negSplit, {
    onlineCents: -5001n,
    posCents: -5000n,
    unallocatedCents: 0n,
    status: 'PROVISIONAL',
  });

  const thirdSplit = allocateSignedAmount(10000n, 'SHARED', 10000n, 20000n);
  assert.deepEqual(thirdSplit, {
    onlineCents: 3333n,
    posCents: 6667n,
    unallocatedCents: 0n,
    status: 'PROVISIONAL',
  });

  const zeroWeight = allocateSignedAmount(25000n, 'SHARED', 0n, 0n);
  assert.deepEqual(zeroWeight, {
    onlineCents: 0n,
    posCents: 0n,
    unallocatedCents: 25000n,
    status: 'UNALLOCATED',
  });

  const singleChannel = allocateSignedAmount(30000n, 'SHARED', 50000n, 0n);
  assert.deepEqual(singleChannel, {
    onlineCents: 30000n,
    posCents: 0n,
    unallocatedCents: 0n,
    status: 'PROVISIONAL',
  });

  const directPos = allocateSignedAmount(12000n, 'POS', 0n, 0n);
  assert.deepEqual(directPos, {
    onlineCents: 0n,
    posCents: 12000n,
    unallocatedCents: 0n,
    status: 'PROVISIONAL',
  });
});

test('financeReportQuery accepts expensePage and export guards reject >5000 expense allocations without truncating', async () => {
  const parsed = financeReportQuery({
    from: '2026-12-01',
    to: '2026-12-09',
    expensePage: '3',
  });
  assert.equal(parsed.expensePage, 3);
  assert.throws(
    () => financeReportQuery({ expensePage: '0' }),
    (err) => err.getStatus() === 400,
  );

  const overflowFinanceExport = new ReportExportService({
    read: async () => ({
      revenue: { total: 1 },
      costTotal: 1,
      cash: { total: 1 },
      expenses: { totalAllocations: 5001 },
    }),
  });
  await assert.rejects(
    () => overflowFinanceExport.read({ format: 'xlsx' }),
    (err) => err.getStatus() === 400,
  );

  const overflowProfitExport = new ProfitExportService({
    read: async () => ({
      revenueTotal: 1,
      costTotal: 1,
      operatingExpenses: { totalAllocations: 5001 },
    }),
  });
  await assert.rejects(
    () => overflowProfitExport.read('7', 'tok', { format: 'pdf' }),
    (err) => err.getStatus() === 400,
  );

  const sections = financeExportSections({
    at: new Date('2026-12-08T00:00:00Z'),
    from: '2026-12-01',
    to: '2026-12-09',
    channel: 'ALL',
    timezone: 'Asia/Ho_Chi_Minh',
    revenue: {
      complete: true,
      summary: [],
      entries: [],
      timing: {},
      posting: {},
    },
    costs: [],
    costEntries: [],
    cash: {
      inflow: '0.00',
      outflow: '0.00',
      net: '0.00',
      complete: true,
      unallocated: 0,
      issues: 0,
      entries: [],
    },
    viewDiagnostics: { mismatchedSales: 0 },
    debts: { rows: [] },
    expenses: {
      storageReady: true,
      status: 'COMPLETE',
      amount: '500.00',
      unallocatedAmount: '0.00',
      entries: [
        {
          expenseCode: 'CP202612-0001',
          expenseCategory: 'RENT',
          channelScope: 'SHARED',
          serviceDate: '2026-12-01',
          periodMonth: '2026-12',
          scheduledAmount: '500.00',
          onlineAmount: '250.00',
          posAmount: '250.00',
          unallocatedAmount: '0.00',
          effectiveStatus: 'FROZEN',
        },
      ],
    },
    operatingProfit: { status: 'COMPLETE', amount: '1200.00' },
    complete: true,
  });
  const book = new Workbook();
  await book.xlsx.load(await renderWorkbook(sections));
  const detailSheet = book.getWorksheet('Chi tiết phân bổ chi phí');
  assert.ok(detailSheet);
  assert.equal(detailSheet.getCell('A2').value, 'CP202612-0001');
  assert.equal(detailSheet.getCell('G2').value, '250.00');
});
