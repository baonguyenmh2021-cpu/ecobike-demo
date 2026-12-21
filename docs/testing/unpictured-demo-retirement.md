# Gỡ sản phẩm DEMO không ảnh — 22/12/2026

Người dùng yêu cầu gỡ các sản phẩm không có hình. Đã ngừng công khai đúng6 SKU cũ `DEMO-XD-01`, `DEMO-XD-02`, `DEMO-XE-01`, `DEMO-XE-02`, `DEMO-PK-01`, `DEMO-PK-02` trên Neon demo `neondb`. Chỉ đổi `products.status` ACTIVE→INACTIVE và tăng version1→2, không xóa bản ghi hoặc dùng bộ lọc giao diện để che lỗi.

`scripts/retire-unpictured-demo.cjs` là thao tác bảo trì demo theo yêu cầu cụ thể này, không phải API/phân quyền UC26 mới. CLI chỉ nhận private `.env.release.private`, target Neon/neondb và cờ `--user-requested-unpublish`. Kiểm tra baseline57 bảng, đúng6 mã/ID gốc1–6, ACTIVE/version1, tên DEMO, không ảnh, không đơn/giữ hàng/cách ly/serial đang xử lý hoặc proposal/schedule còn mở. Tất cả khóa và kiểm tra nằm trong cùng transaction, operation lock→native products→inventories; điều kiện không khớp chặn toàn bộ.

Audit kỹ thuật `DEMO_CATALOG_UNPUBLISHED`, actor NULL và nguồn `USER_REQUESTED_DEMO_UNPUBLICATION` giữ snapshot gốc. Không giả Owner/Kho hoặc sửa bootstrap đã áp dụng. Cùng operation trả kết quả gốc, không ghi lại status/version; proof lỗi bị chặn. Test namespace chỉ được dùng trên localhost và `ecobike_test_codex_*`, có `current_database()` guard. Không mutate `ecobike_db`.

## Bằng chứng

- Preflight READ ONLY đã xác nhận6 SKU không ảnh, version1, không order lines/reserved/quarantine; `--apply` đã COMMIT6 dòng và1 audit.
- So sánh READ ONLY22 tập products (trừ hai trường được phép đổi), stock, serial, ảnh/specs, order/payment/refund, công nợ, thu chi, PO/receiving, approvals, price history và warranty: không đổi. Tổng20 sản phẩm được giữ lại;12 ACTIVE có24 ảnh,6 INACTIVE vừa gỡ,2 draft cũ.
- PostgreSQL local finance57 bảng: **1/1 PASS**, gồm chặn ảnh/hàng giữ, lỗi audit→rollback toàn bộ, replay→một audit, không đổi trường khác/tồn/ledger. Toàn bộ fixture rollback; không cleanup bằng xóa history. `logs/retire-unpictured-tests.log`.
- Root build PASS (Vite7.27s); audit units **21/21 PASS**.
- Chrome READ ONLY trên app5175→Neon: đúng12 sản phẩm/1 trang;6 API chi tiết cũ404;12 API chi tiết mới/24 hash ảnh khớp;390/768/1024/1440/1920 không overflow, không console/page/network error. Screenshot mới đã quan sát. Không có mutation fixture trên cloud.

Sau áp dụng mở `http://127.0.0.1:5175/products` và F5. Sáu SKU cũ vẫn tra cứu được trong nghiệp vụ nội bộ theo quyền/trạng thái; không còn công khai hoặc mua thêm qua catalogue. Lịch sử bootstrap ngày22/12 trước thao tác này vẫn ghi18 ACTIVE đúng tại thời điểm đó; snapshot hiện tại là12 ACTIVE. Bộ12 SKU đã duyệt và dataset hash gốc giữ nguyên.
