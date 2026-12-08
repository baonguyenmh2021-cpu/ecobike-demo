# Kiểm thử Stage 5B — Chi phí vận hành & Storefront Images

## Phạm vi cơ sở dữ liệu
- **57 bảng chuẩn giữ nguyên:** `ecobike_db` và `ecobike_test_codex_nguyen_finance_20261202` không thay đổi.
- **60 bảng kiểm thử cô lập:** `ecobike_test_codex_nguyen_expenses_20261208` được khởi tạo bằng `001_schema.sql`, `001_seed_demo.sql` và `database/migrations/002_expenses.sql` (`60` `BASE TABLE`). Mọi worker nền (`INVENTORY_ALERT_WORKER_ENABLED`, `PRICING_WORKER_ENABLED`, `HOLD_SWEEP_ENABLED`, `NOTIFICATION_WORKER_ENABLED`) đều tắt (`false`).

## Bộ kiểm thử đã viết & xác minh
1. **Backend Unit (`backend/test/expenses.unit.test.cjs`, `profit-report.unit.test.cjs`, `report-export.unit.test.cjs`):**
   - Kiểm tra metadata quyền `@Permissions('UC41')` trên các endpoint ghi và từ chối quyền báo cáo (`UC44`/`UC52`/`UC59`) bằng `403`.
   - Kiểm tra `parseExpensePeriodMonth`, `enumerateVietnamMonths` qua mốc năm, `allocateSignedAmount` với `SHARED` dương/âm (half-up `ONLINE`, phần dư `POS`), `UNALLOCATED` khi tổng doanh số bằng `0`, kênh đơn lẻ và `expensePage` / guard tràn `> 5000` dòng trên cả XLSX và PDF.
2. **Backend Integration 60 bảng (`backend/test/expenses.integration.test.cjs` + bộ báo cáo):**
   - Khẳng định `current_database()` có đúng `60` bảng; chặn `401`, `warehouse`/`manager`/`user` (`403`), `owner` ghi (`403`), phiên `PASSWORD_CHANGE_ONLY` (`403`), thiếu/sai CSRF (`403`), nhân sự chỉ có `UC44`/`UC52`/`UC59` không có `UC41` (`403`), lệch tổng lịch (`400`), đường dẫn minh chứng không an toàn (`400`).
   - Chứng minh hạch toán dồn tích (chi phí không có dòng chi tiền vẫn giảm `operatingProfit` trong khi `cash.outflow = 0.00`), và ngược lại dòng `cash_transactions OUT` đứng riêng không tự biến thành chi phí.
   - Kiểm tra phân bổ trả trước nhiều tháng, idempotency replay/conflict (`409`), trùng `(sourceType, sourceId, sourceLine)` (`409`), lọc ngày con trong tháng vẫn dùng trọng số doanh số `SALE` **cả tháng lịch**, làm tròn 1 xu (`50.01 / 50.00`), đồng thời hóa (concurrency) giữa `confirmExpense` và `closePeriod`, bất biến tháng `CLOSED` (chặn ghi mới/điều chỉnh vào tháng `CLOSED`, chỉ cho điều chỉnh tham chiếu `correction_of_id` vào tháng `OPEN`), và khớp chính xác giữa `UC44`, `UC59` và file `UC45` XLSX/PDF.
3. **Frontend Component Tests (`frontend/test/components/expenses.test.tsx`, `finance-report.test.tsx`, `profit-report.test.tsx`):**
   - Kiểm tra kiểm hợp lệ tổng lịch trước khi gọi API, giữ `Idempotency-Key` qua lần thử lại khi rớt mạng, lập điều chỉnh âm, chốt kỳ tháng, chế độ chỉ đọc cho Owner và phân trang độc lập `expensePage`.
4. **Browser E2E & Storefront Images (`frontend/test/e2e/expenses.spec.ts`, Chrome thực + Axe):**
   - Chạy kịch bản thật từ xác nhận chứng từ -> 5 độ rộng (`390/768/1024/1440/1920`) -> chốt kỳ -> điều chỉnh kỳ sau -> đối chiếu `UC44` & `UC59`, kiểm tra `0` lỗi Axe và `0` lỗi console/HTTP.
   - Kiểm tra trang chủ `/` và danh sách `/products` tải đầy đủ ảnh WebP nội bộ (`naturalWidth > 0`, đa dạng nhóm xe đạp điện, địa hình, xe máy điện, trẻ em, phụ kiện), không phát sinh `404`.
