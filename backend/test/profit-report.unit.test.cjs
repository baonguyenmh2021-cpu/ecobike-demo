const { test } = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { Workbook } = require('exceljs');

const {
  profitReportQuery,
  profitExportQuery,
} = require('../dist/modules/reporting/profit-report.query');
const { percentRatio } = require('../dist/modules/reporting/report-decimal');
const {
  profitExportSections,
  ProfitExportService,
} = require('../dist/modules/reporting/profit-export.service');
const { renderWorkbook } = require('../dist/modules/reporting/report-export.service');
const {
  ProfitReportController,
} = require('../dist/modules/reporting/profit-report.controller');
const { REQUIRED_PERMISSIONS } = require('../dist/modules/auth/permissions.decorator');
const { PermissionGuard } = require('../dist/modules/auth/permission.guard');

test('UC59 profit query uses Vietnam defaults, independent costPage, and rejects finance/cash filters', () => {
  assert.deepEqual(
    profitReportQuery({ page: '2', costPage: '3' }, new Date('2026-11-30T17:00:00Z')),
    {
      from: '2026-12-01',
      to: '2027-01-01',
      channel: 'ALL',
      page: 2,
      costPage: 3,
      expensePage: 1,
    },
  );
  assert.deepEqual(profitExportQuery({ format: 'xlsx', channel: 'ONLINE', from: '2026-11-01', to: '2026-12-01' }), {
    format: 'xlsx',
    query: { from: '2026-11-01', to: '2026-12-01', channel: 'ONLINE', page: 1, costPage: 1, expensePage: 1 },
  });
});

for (const bad of [
  { cashPage: '1' },
  { format: 'pdf' },
  { costPage: '0' },
  { costPage: '1000000' },
  { costPage: ['1', '2'] },
  { authorized: 'true' },
]) {
  test('UC59 profit query rejects ' + JSON.stringify(bad), () => {
    assert.throws(() => profitReportQuery(bad), (err) => err.getStatus() === 400);
  });
}

for (const badExport of [
  {},
  { format: 'csv' },
  { format: ['xlsx', 'pdf'] },
  { format: 'pdf', page: '2' },
  { format: 'xlsx', costPage: '2' },
  { format: 'xlsx', channel: 'SHARED' },
]) {
  test('UC45 profit export query rejects ' + JSON.stringify(badExport), () => {
    assert.throws(() => profitExportQuery(badExport), (err) => err.getStatus() === 400);
  });
}

test('UC59 exact bigint percentRatio computes margins cleanly and returns null when net <= 0', () => {
  assert.equal(percentRatio('50.00', '200.00'), '25.00');
  assert.equal(percentRatio('1.00', '3.00'), '33.33');
  assert.equal(percentRatio('2.00', '3.00'), '66.67');
  assert.equal(percentRatio('-10.00', '200.00'), '-5.00');
  assert.equal(percentRatio('999999999999999.99', '999999999999999.99'), '100.00');
  assert.equal(percentRatio('-20.00', '0.00'), null);
  assert.equal(percentRatio('41.50', '-20.00'), null);
});

test('UC59/UC45 profit export enforces both UC59 and UC45 metadata, overflow check, and unavailable expenses', async () => {
  const readPerms = Reflect.getMetadata(REQUIRED_PERMISSIONS, ProfitReportController.prototype.read);
  const exportPerms = Reflect.getMetadata(
    REQUIRED_PERMISSIONS,
    ProfitReportController.prototype.exportFile,
  );
  assert.deepEqual(readPerms, ['UC59']);
  assert.deepEqual(exportPerms, ['UC59', 'UC45']);

  for (const permissions of [[], ['UC59'], ['UC45'], ['UC44', 'UC45']]) {
    const guard = new PermissionGuard({ getAllAndOverride: () => ['UC59', 'UC45'] });
    assert.throws(
      () =>
        guard.canActivate({
          getHandler() { return ProfitReportController.prototype.exportFile; },
          getClass() { return ProfitReportController; },
          switchToHttp: () => ({ getRequest: () => ({ auth: { permissions } }) }),
        }),
      (err) => err.getStatus() === 403,
    );
  }

  const sections = profitExportSections({
    at: new Date('2026-12-08T00:00:00Z'),
    timezone: 'Asia/Ho_Chi_Minh',
    from: '2026-12-01',
    to: '2027-01-01',
    channel: 'ALL',
    page: 1,
    costPage: 1,
    pageSize: 5001,
    basis: 'ACCRUAL_SNAPSHOT_NOT_CASH',
    revenueTotal: 1,
    revenueEntries: [],
    costTotal: 1,
    costEntries: [],
    channels: [
      {
        channel: 'ONLINE',
        salesRevenue: '100.00',
        returnsRevenue: '20.00',
        netRevenue: '80.00',
        vat: '8.00',
        shipping: '5.00',
        delivered: 1,
        placed: 1,
        soldCogs: '50.00',
        reversedCogs: '10.00',
        netCogs: '40.00',
        revenueIssues: 0,
        costIssues: 0,
        issues: 0,
        grossComplete: true,
        grossProfit: '40.00',
        knownValidGrossProfit: '40.00',
        grossMarginPct: '50.00',
        grossMarginStatus: 'OK',
      },
    ],
    totals: {
      salesRevenue: '100.00',
      returnsRevenue: '20.00',
      netRevenue: '80.00',
      soldCogs: '50.00',
      reversedCogs: '10.00',
      netCogs: '40.00',
      delivered: 1,
      placed: 1,
      revenueIssues: 0,
      costIssues: 0,
    },
    grossComplete: true,
    grossProfit: { status: 'COMPLETE', amount: '40.00', knownValidAmount: '40.00' },
    grossMargin: { status: 'OK', percentage: '50.00', nonPositiveRevenue: false },
    operatingExpenses: { status: 'STORAGE_REVIEW_REQUIRED', amount: null },
    operatingProfit: { status: 'INCOMPLETE_EXPENSES', amount: null },
    operatingMargin: { status: 'INCOMPLETE_EXPENSES', percentage: null },
    diagnostics: {
      timing: { sales: 0, returns: 0 },
      viewDiagnostics: { mismatchedSales: 0 },
      posting: { payments: 0, refunds: 0, orphans: 0 },
    },
    complete: false,
  });

  const buffer = await renderWorkbook(sections);
  const book = new Workbook();
  await book.xlsx.load(buffer);
  const summary = book.getWorksheet('Tổng hợp lợi nhuận');
  assert.equal(summary.getCell('B8').value, '40.00');
  assert.equal(summary.getCell('B9').value, '50.00%');
  assert.equal(
    summary.getCell('B10').value,
    'Chưa khả dụng - chưa có chứng từ và lịch phân bổ xác nhận',
  );
  assert.equal(summary.getCell('B11').value, 'Chưa khả dụng');

  const closedSections = profitExportSections({
    at: new Date('2026-12-08T00:00:00Z'),
    timezone: 'Asia/Ho_Chi_Minh',
    from: '2026-12-01',
    to: '2026-12-09',
    channel: 'ALL',
    page: 1,
    costPage: 1,
    expensePage: 1,
    pageSize: 20,
    basis: 'ACCRUAL_SNAPSHOT_NOT_CASH',
    revenueTotal: 1,
    revenueEntries: [],
    costTotal: 1,
    costEntries: [],
    channels: [
      {
        channel: 'ONLINE',
        salesRevenue: '100.00',
        returnsRevenue: '20.00',
        netRevenue: '80.00',
        vat: '0.00',
        shipping: '0.00',
        delivered: 1,
        placed: 1,
        soldCogs: '50.00',
        reversedCogs: '10.00',
        netCogs: '40.00',
        revenueIssues: 0,
        costIssues: 0,
        issues: 0,
        grossComplete: true,
        grossProfit: '40.00',
        knownValidGrossProfit: '40.00',
        grossMarginPct: '50.00',
        grossMarginStatus: 'OK',
      },
    ],
    totals: {
      salesRevenue: '100.00',
      returnsRevenue: '20.00',
      netRevenue: '80.00',
      soldCogs: '50.00',
      reversedCogs: '10.00',
      netCogs: '40.00',
      delivered: 1,
      placed: 1,
      revenueIssues: 0,
      costIssues: 0,
    },
    grossComplete: true,
    grossProfit: { status: 'COMPLETE', amount: '40.00', knownValidAmount: '40.00' },
    grossMargin: { status: 'OK', percentage: '50.00', nonPositiveRevenue: false },
    operatingExpenses: {
      storageReady: true,
      status: 'COMPLETE',
      amount: '15.00',
      directOrAllocatedAmount: '15.00',
      onlineAmount: '15.00',
      posAmount: '0.00',
      unallocatedAmount: '0.00',
      closedMonthsComplete: true,
      hasProvisional: false,
      hasUnallocated: false,
      months: [],
      totalAllocations: 1,
      entries: [
        {
          allocationId: '1',
          expenseId: '1',
          expenseCode: 'CP202612-0001',
          expenseCategory: 'RENT',
          channelScope: 'ONLINE',
          documentRef: 'HD-RENT-12',
          description: 'Thuê mặt bằng',
          expenseStatus: 'CONFIRMED',
          correctionOfId: null,
          serviceDate: '2026-12-01',
          periodMonth: '2026-12',
          scheduledAmount: '15.00',
          onlineAmount: '15.00',
          posAmount: '0.00',
          unallocatedAmount: '0.00',
          effectiveStatus: 'FROZEN',
          periodClosed: true,
        },
      ],
    },
    operatingProfit: { status: 'COMPLETE', amount: '25.00' },
    operatingMargin: { status: 'OK', percentage: '31.25' },
    diagnostics: {
      timing: { sales: 0, returns: 0 },
      viewDiagnostics: { mismatchedSales: 0 },
      posting: { payments: 0, refunds: 0, orphans: 0 },
    },
    complete: true,
  });
  const closedBook = new Workbook();
  await closedBook.xlsx.load(await renderWorkbook(closedSections));
  const closedSummary = closedBook.getWorksheet('Tổng hợp lợi nhuận');
  assert.equal(closedSummary.getCell('B10').value, '15.00');
  assert.equal(closedSummary.getCell('B11').value, '25.00');
  assert.equal(closedSummary.getCell('B12').value, '31.25%');
  assert.equal(closedBook.getWorksheet('Chi tiết phân bổ chi phí').getCell('A2').value, 'CP202612-0001');

  const overflowService = new ProfitExportService({
    read: async () => ({ revenueTotal: 5001, costTotal: 1 }),
  });
  await assert.rejects(
    () => overflowService.read('7', 'tok', { format: 'xlsx' }),
    (err) => err.getStatus() === 400,
  );
});
