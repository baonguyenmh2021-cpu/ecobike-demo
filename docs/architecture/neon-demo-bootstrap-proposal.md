# Đề xuất khởi tạo nền tảng và dữ liệu demo an toàn trên Neon (`neondb`)

Ngày đề xuất: 2026-12-14  
Phạm vi áp dụng: Database demo độc lập `neondb` trên Neon Free Singapore (`57` bảng baseline `database/migrations/001_schema.sql`). Không áp dụng cho `ecobike_db` hoặc các database test cục bộ.

## 1. Bối cảnh và vấn đề kỹ thuật cần quyết định

`neondb` hiện đã khởi tạo xong **57 bảng, 4 views, 572 constraints** nhưng **hoàn toàn trống** (`roles = 0`, `permissions = 0`, `system_settings = 0`, `users = 0`, `employees = 0`, `products = 0`).

Theo kiểm tra trực tiếp mã nguồn backend (`backend/src/modules/users/`, `rbac/`, `employees/`, `auth/`, `inventory/`, `stock-counts/`, `warranties/`):

1. **Vòng khóa khởi tạo tài khoản đặc quyền (`UC60`):**
   - Đăng ký công khai (`POST /api/auth/register`) chỉ tạo tài khoản vai trò `CUSTOMER`.
   - Tạo nhân viên thường (`StaffAccountsService.create`) yêu cầu một tài khoản **`ADMIN` đang `ACTIVE` (`FULL` session + quyền `UC60`)**.
   - Tạo tài khoản `ADMIN` hoặc `OWNER` qua luồng chuẩn (`StaffApprovalService`) yêu cầu đồng thời **một `ADMIN` (`FULL` + `UC60`)** đề xuất/kích hoạt **và một `OWNER` độc lập khác (`FULL`)** phê duyệt (`actor === requestedBy` bị chặn `403`).
   - Trên database có `users = 0`, không thể dùng API HTTP để tạo `ADMIN` hay `OWNER` đầu tiên nếu chưa có cặp tài khoản khởi tạo (**Genesis Pair**).
2. **Yêu cầu ràng buộc bảng khác:**
   - `warranty_policies.approved_by` là `bigint NOT NULL` (tham chiếu người duyệt chính sách `OWNER`).
   - `StockCountsService` / `InventoryCountSnapshotService` (`UC30`) và báo cáo tồn kho (`UC53`) yêu cầu `inventories`, `vehicle_units` và `stock_movements` (`OPENING`) khớp nhau ngay từ đầu; nếu chỉ chèn `inventories` mà thiếu sổ biến động `OPENING` hoặc sai đếm serial xe thì kiểm kê sẽ từ chối.
3. **Giới hạn an toàn bắt buộc:**
   - **Không** chạy nguyên `database/seeds/development/001_seed_demo.sql` lên Neon internet (chứa mật khẩu công khai `Demo@1234`, `Temp@1234`, dữ liệu đơn/thanh toán/audit giả lập của dev).
   - **Không** sao chép `ecobike_test_*` hay đụng `ecobike_db`, **không** áp `002_expenses.sql` (`60` bảng) lên Neon.
   - **Không** tự cấp thêm quyền `UC60`/`UC61` cho `OWNER`, **không** bỏ qua duyệt độc lập đối với các tài khoản `ADMIN`/`OWNER` phát sinh về sau, **không** tạo `approval_requests`/`STAFF_ACCOUNT_CREATED`/`email_verified_at` giả cho tài khoản khởi tạo.

---

## 2. Phần nền tảng chắc chắn giống nhau (không cần hỏi lại)

Khi người dùng duyệt chạy bootstrap vào `neondb`, script sẽ thực thi trong **một transaction duy nhất** với advisory lock `pg_advisory_xact_lock`, TLS `sslmode=verify-full`, từ chối `ecobike_db` / `ecobike_test_*`, và **chỉ chạy khi database đích chưa có `roles` và `users`** (chống chạy trùng / không ghi đè dữ liệu hiện có):

1. **RBAC nền tảng (`roles`, `permissions`, `role_inheritance`, `role_permissions`):**
   - Đúng 9 vai trò (`ACCOUNT_USER` abstract, `CUSTOMER`, `SALES_STAFF`, `WAREHOUSE_STAFF`, `TECHNICIAN`, `ACCOUNTANT`, `MANAGER`, `OWNER`, `ADMIN`), kế thừa từ `ACCOUNT_USER`, quyền `UC01..UC64` đúng ma trận gốc (`OWNER` giữ `UC54..UC59`, không có `UC60..UC64`; `ADMIN` giữ `UC60..UC64`).
2. **`system_settings` bắt buộc theo code Backend (`28` key chuẩn):**
   - `LOGIN_MAX_ATTEMPTS`, `LOGIN_BLOCK_MINUTES`, `PASSWORD_*`, `SESSION_IDLE_MINUTES`, `SESSION_ABSOLUTE_HOURS`, `LIMITED_SESSION_MINUTES`, `TEMP_PASSWORD_HOURS`, `OTP_TTL_MINUTES`, `OTP_MAX_ATTEMPTS`, `OTP_RESEND_SECONDS`, `OTP_MAX_SENDS`, `HOLD_TTL_MINUTES`, `PUBLIC_LOW_STOCK_THRESHOLD`, `MANAGER_PO_LIMIT`, `MAX_IMAGES_PER_SKU`, `MAX_IMAGE_MB`, `POS_DRAFT_TTL_DAYS`, `RETURN_WINDOW_DAYS`, `PROMOTION_MAX_PER_ORDER`, `FEEDBACK_SLA_HOURS`, `AUDIT_RETENTION_DAYS`.
   - Cấu hình thuế/phí demo (`CHECKOUT_TAX_RATE_PERCENT=0`, `CHECKOUT_DELIVERY_FEE_VND=0`) tiếp tục đọc qua env trên Render theo `docs/requirements/submission-demo-policy.md`.
3. **Bảo mật thông tin đăng nhập khởi tạo:**
   - Mật khẩu tạm sinh ngẫu nhiên CSPRNG (`crypto.randomBytes`), băm bằng chuẩn `scrypt$v1$32768$8$3$...`, đặt `must_change_password = true`, `temporary_password_expires_at = now() + TEMP_PASSWORD_HOURS` (hết hạn bắt buộc đổi mật khẩu ở lần đăng nhập đầu), `email_verified_at = NULL` (trừ khách hàng thử nghiệm nếu được duyệt tạo sẵn).
   - **Không** ghi mật khẩu tạm ra stdout, log, JSON output, audit hay GitHub; chỉ xuất duy nhất vào file private ignored cục bộ (ví dụ `backend/.demo-credentials.private`).
   - Sau khi bootstrap cặp Genesis, mọi tài khoản `OWNER`/`ADMIN` tạo thêm về sau **bắt buộc** đi qua đúng quy trình đề xuất -> Owner duyệt độc lập -> Admin kích hoạt trên giao diện (`UC60`).

---

## 3. Hai quyết định còn thiếu cần người dùng chốt

### Quyết định 1 — Phạm vi tài khoản khởi tạo ban đầu

- **Phương án 1A (Khuyến nghị — Tối giản chỉ cặp Genesis `ADMIN` + `OWNER`):**
  - Bootstrap chỉ tạo **1 tài khoản `ADMIN`** + **1 tài khoản `OWNER`** (kèm hồ sơ `employees`, mật khẩu tạm ngẫu nhiên riêng, bắt buộc đổi mật khẩu khi đăng nhập đầu, `approval_requests = 0`).
  - Sau khi deploy và đổi mật khẩu xong, người vận hành đăng nhập `ADMIN` để tự tạo thật các tài khoản nhân viên tác nghiệp (`Sales`, `Warehouse`, `Accountant`, `Technician`, `Manager`) qua UI `UC60` (tạo thật, outbox thật).
  - *Ưu điểm:* Sạch nhất về quản trị quyền, chứng minh luồng `UC60` hoạt động thật trên cloud. *Nhược điểm:* Cần thao tác tạo 5 nhân viên và đổi mật khẩu lần đầu trước buổi demo.

- **Phương án 1B (Genesis `ADMIN` + `OWNER` + 5 tài khoản vai trò tác nghiệp demo + 1 khách demo):**
  - Bootstrap tạo cặp Genesis `ADMIN` + `OWNER` **cùng** 5 tài khoản tác nghiệp (`SALES_STAFF`, `WAREHOUSE_STAFF`, `TECHNICIAN`, `ACCOUNTANT`, `MANAGER`) với mật khẩu tạm ngẫu nhiên riêng từng tài khoản (`must_change_password = true`, không dùng `Demo@1234`, không giả `approval_requests`/`email_verified_at`) và tùy chọn 1 tài khoản `CUSTOMER` demo.
  - *Ưu điểm:* Giảng viên/người demo mở web có sẵn đủ 7 vai trò quản lý để thử ngay sau khi đổi mật khẩu ban đầu (không phải tự tạo tay 5 tài khoản nếu chưa bật mail relay). *Nhược điểm:* Phát sinh 7–8 cặp credentials tạm trong file private cần quản lý.

### Quyết định 2 — Phạm vi dữ liệu danh mục / tồn kho minh họa (`[DEMO]`)

- **Phương án 2A (Khuyến nghị — Có bộ danh mục/tồn kho `[DEMO]` tối thiểu để chạy được luồng mua/xuất/PO ngay):**
  - Nạp tập nhỏ dữ liệu minh họa **gắn nhãn `[DEMO]` rõ ràng**:
    - `vehicle_types` (3 loại), `product_categories`, `brands` (`EcoBike Demo`).
    - `warranty_policies` (`DEMO-V1`, `approved_by` gắn Genesis `OWNER`).
    - Khoảng 4–6 SKU mẫu (`[DEMO] Xe đạp địa hình`, `[DEMO] Xe đạp điện`, `[DEMO] Mũ bảo hiểm`, `[DEMO] Má phanh`) trạng thái `ACTIVE`, `inventories` + `vehicle_units` (`AVAILABLE`) khớp `stock_movements` loại `OPENING` (để `UC30` kiểm kê & `UC53` tồn kho cân bằng ngay).
    - 2 `suppliers` (`[DEMO]`), 2 `carriers` (`[DEMO]`), 1–2 khuyến mãi `ACTIVE` (`[DEMO]`), và `PO_MONTHLY_BUDGET:YYYY-MM` tháng hiện tại để thử được luồng `UC31`/`UC50`/`UC58`.
    - **Tuyệt đối `0` dữ liệu giao dịch giả:** 0 đơn hàng, 0 thanh toán, 0 hóa đơn, 0 công nợ, 0 thu chi, 0 phản hồi/đánh giá, **0 ảnh giả (`reference:` / external placeholder)** — phần media giữ là mục chưa hoàn thành cho tới khi có ảnh thật từ người dùng.

- **Phương án 2B (Chỉ RBAC + `system_settings` + tài khoản khởi tạo, `products = 0`):**
  - Không nạp sẵn bất kỳ sản phẩm, nhà cung cấp hay tồn kho nào; bạn tự tạo nhà cung cấp (`UC47`), tạo SKU nháp (`UC26`), duyệt kích hoạt (`UC55`), lập PO nhập hàng và QC (`UC31`/`UC50`/`UC27`) hoàn toàn bằng tay trên UI trước khi có hàng để bán.

---

## 4. Ma trận sẵn sàng sau khi bạn chọn phương án

| Thành phần | Trạng thái hiện tại | Sau khi chốt Proposal |
|---|---|---|
| Baseline 57 bảng Neon (`neondb`) | Đã khởi tạo (`0` dòng dữ liệu) | Giữ nguyên 57 bảng, không chạy lại `init-neon-demo.cjs` |
| RBAC + `system_settings` | Đã chuẩn hóa danh mục & kiểm tra đơn vị | Nạp idempotent 1 lần khi DB chưa có dữ liệu |
| Tài khoản khởi tạo & Demo catalog | Chờ bạn chọn 1A/1B và 2A/2B | Script `--apply` thực thi an toàn, ghi mật khẩu vào file private ignored |
| Render Backend & Vercel Live | Tạm hoãn theo yêu cầu | Chỉ tạo/deploy khi bạn cho phép tiếp tục Render |
