# UC48 — Quản lý chính sách khuyến mãi

- Quyền: `UC48` với phiên `FULL` và nhân viên `ACTIVE` (`MANAGER`).
- Quy tắc cốt lõi:
  - Mỗi đơn áp dụng tối đa 1 mã (`stackable = false` bắt buộc, từ chối `stackable: true`).
  - `PERCENTAGE`: `0 < discountValue <= 100`; `FIXED`: `discountValue > 0` (và `maxDiscount >= discountValue` nếu có).
  - `endDate > startDate`; không kích hoạt được chương trình đã hết hạn.
  - `scopeType`: `ALL` (không gắn SKU) hoặc `SKU` (bắt buộc ít nhất 1 sản phẩm hợp lệ trong `promotion_products`).
  - Chuyển trạng thái (`DRAFT` / `INACTIVE` ↔ `ACTIVE`) hoặc cập nhật điều kiện không làm thay đổi các `orders` đã chốt giá; không giảm `maxUses` nhỏ hơn số lượt đã dùng.

## Endpoints
- `GET /api/promotions?q=&status=&channel=&page=` — danh sách phân trang (20 bản ghi/trang), tìm kiếm literal theo mã.
- `GET /api/promotions/options?q=` — danh sách sản phẩm (`id, sku, name, status`) để chọn phạm vi SKU.
- `GET /api/promotions/:id` — chi tiết kèm `usedCount`, `products`, `revision` SHA-256.
- `POST /api/promotions` — tạo chương trình mới ở trạng thái `DRAFT` (CSRF + UUID `Idempotency-Key`).
- `PATCH /api/promotions/:id` — cập nhật điều kiện (`expectedRevision` + `reason`, khóa hàng trước khi ghi).
- `POST /api/promotions/:id/activate` — kích hoạt thành `ACTIVE` (kiểm tra còn hạn, không cộng dồn, hợp lệ phạm vi).
- `POST /api/promotions/:id/disable` — ngừng áp dụng (`INACTIVE`), giữ nguyên đơn đã chốt.
