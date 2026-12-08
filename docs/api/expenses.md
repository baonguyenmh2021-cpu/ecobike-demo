# API Chi phí vận hành & Chốt kỳ (Stage 5B — UC41 / UC44 / UC59)

## Mục tiêu & Giới hạn
- Bổ sung 3 bảng additive (`database/migrations/002_expenses.sql`): `expense_period_closures`, `operating_expenses`, `expense_allocations` và sequence `operating_expenses_voucher_seq`.
- Toàn bộ `001_schema.sql` (`57` bảng nền tảng) và `ecobike_db` được giữ nguyên; hệ thống tự nhận diện chế độ 57 vs 60 bảng thông qua `ExpenseReadService.hasExpenseStorage`. Khi chưa bật lưu trữ 60 bảng, `UC44`/`UC59`/`UC45` trả `STORAGE_REVIEW_REQUIRED` (`amount: null`).
- **Ranh giới ghi dữ liệu:** Chỉ tài khoản có vai trò cụ thể đang hoạt động `ACCOUNTANT` (`users` + `roles` + `employees`), phiên `FULL`, quyền `UC41`, `x-csrf-token` hợp lệ và `Idempotency-Key` dạng UUID mới được xác nhận chứng từ, lập điều chỉnh hoặc chốt kỳ tháng.

## Endpoints

### `GET /api/expenses?from=YYYY-MM-DD&to=YYYY-MM-DD&channel=ALL|ONLINE|POS&page=N`
- **Quyền đọc:** Kế toán (`UC41` hoặc `UC44`), hoặc Owner (`UC59`, vai trò `OWNER` đang hoạt động, chỉ đọc). Tất cả yêu cầu phiên `FULL`. Trả `Cache-Control: private, no-store`.
- Chạy trên **1 transaction `REPEATABLE READ READ ONLY`**.
- Trả danh sách chứng từ phát sinh dịch vụ trong kỳ (`vouchers`, phân trang theo `page`) và `summary: ExpensePeriodProjection`.

### `GET /api/expenses/periods?from=YYYY-MM-DD&to=YYYY-MM-DD`
- Trả danh sách tối đa 24 tháng (`YYYY-MM`) nằm trong kỳ `[from, to)`, gồm trạng thái `OPEN` / `CLOSED`, doanh số `SALE` (`onlineSale`, `posSale`), tổng chi phí theo lịch (`totalExpense`), `version` (`0` nếu tháng chưa khởi tạo dòng `expense_period_closures`), `closedAt`.

### `GET /api/expenses/:id`
- Trả chi tiết chứng từ (`header`), từng dòng lịch (`allocations` gồm `FROZEN` / `PROVISIONAL` / `UNALLOCATED`) và danh sách bút toán điều chỉnh (`adjustments`) tham chiếu `correction_of_id`.

### `POST /api/expenses`
- **Quyền ghi:** `@Permissions('UC41')` + `requireActiveAccountantOnClient` + `requireCsrf` + `Idempotency-Key` UUID.
- **Body:** `sourceType`, optional `sourceId` (bắt buộc nếu `sourceType !== 'ACCOUNTING_VOUCHER'`), optional `sourceLine`, `expenseCategory` (`RENT | SALARY | UTILITIES | SOFTWARE | MAINTENANCE | MARKETING | OTHER`), `channelScope` (`ONLINE | POS | SHARED`), `documentRef`, optional `evidenceUrl` (`https://...` hoặc `/assets/...`), `description`, `amount` (dương), `schedule` (mảng `{ serviceDate, amount }`, tổng từng dòng phải bằng chính xác `amount` theo cent).
- Khóa tăng dần theo `period_month` trên `expense_period_closures FOR UPDATE`. Chặn (`409 Conflict`) nếu bất kỳ tháng nào trong lịch đã `CLOSED` hoặc trùng `(source_type, source_id, source_line)`.
- Phân bổ `SHARED` sử dụng `SALE` toàn tháng (làm tròn `half-up` cho `ONLINE`, phần dư 1 xu chuyển về `POS`; nếu `online + pos = 0` đánh dấu `UNALLOCATED`).
- Ghi audit `EXPENSE_CONFIRMED` trong cùng `PoolClient` transaction.

### `POST /api/expenses/:id/adjustments`
- Tạo bút toán `ADJUSTMENT` không ghi đè chứng từ gốc, tham chiếu `correction_of_id = :id` và **chỉ cho phép đưa vào các tháng đang `OPEN`**.
- Yêu cầu `expectedVersion` khớp phiên bản hiện tại của chứng từ gốc; chặn điều chỉnh chồng lên chính một bản ghi điều chỉnh khác.
- Cho phép `amount` âm (giảm trừ) hoặc dương (bổ sung), các dòng lịch khác 0 có tổng bằng `amount`. Ghi audit `EXPENSE_ADJUSTMENT_CREATED`.

### `POST /api/expenses/periods/:month/close`
- Yêu cầu `expectedVersion` (`0` nếu chưa khởi tạo row `expense_period_closures`, hoặc đúng `version` hiện tại).
- Chặn (`409 Conflict`) nếu tháng đã `CLOSED` hoặc vẫn còn đơn hàng `invalidSales > 0` / thiếu ngày giao hoàn tất `undatedSalesInMonth > 0` trong tháng `month`.
- Đóng băng toàn bộ dòng `expense_allocations` trong tháng sang `allocation_status = 'FROZEN'`, lưu `online_sale_amount`, `pos_sale_amount`, `total_expense_amount`, `source_fingerprint` SHA-256 và audit `EXPENSE_PERIOD_CLOSED`.

## Ảnh hưởng lên `UC44` / `UC59` / `UC45`
- Khi lưu trữ 60 bảng tồn tại (`storageReady = true`):
  - Tháng `OPEN` chưa có chứng từ -> `status = 'OPEN_PERIOD_UNCLOSED'`, `amount = null`, `operatingProfit = { status: 'INCOMPLETE_EXPENSES', amount: null }`.
  - Tháng `OPEN` có chứng từ -> `status = 'PROVISIONAL'`, `operatingProfit.status = 'PROVISIONAL'`, `complete = false`.
  - Tất cả tháng đã `CLOSED` và kênh = `ALL` -> `status = 'COMPLETE'`, `operatingProfit.status = 'COMPLETE'`, `complete = grossComplete`.
  - Nếu tháng `CLOSED` có chi phí `SHARED` chưa phân được kênh (`unallocatedAmount !== '0.00'`) và bộ lọc là `ONLINE` hoặc `POS` -> `status = 'PROVISIONAL_UNALLOCATED'`, `complete = false`.
- `UC45` (`GET /api/reports/export` và `GET /api/reports/profit/export`) đọc chung projection trên và bổ sung sheet `Chi tiết phân bổ chi phí` khi có dòng phân bổ, kiểm tra giới hạn `5000` dòng toàn nguồn trước khi xuất XLSX/PDF.
