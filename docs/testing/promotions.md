# UC48 — Kiểm thử chính sách khuyến mãi

- Backend integration (`backend/test/promotions.integration.test.cjs`, chạy bằng `node --test --test-concurrency=1` trên `ecobike_test_codex_nguyen_finance_20261202` với 57 bảng và workers tắt):
  - Tạo `DRAFT`, replay `Idempotency-Key` cùng/khác payload, kích hoạt `ACTIVE`, xuất hiện trên `GET /api/products/:sku` (`promotionPreview`) khi `isPublic = true`.
  - Cập nhật & ngừng áp dụng không làm thay đổi `orders` đã chốt giá; kiểm tra ràng buộc `maxUses >= usedCount`.
  - Kiểm tra ngoại lệ `400/403/409`: phần trăm > 100, `endDate <= startDate`, `stackable: true`, phạm vi `SKU` rỗng hoặc `ALL` có SKU, kích hoạt mã đã hết hạn, sai quyền/CSRF, rollback khi lỗi `audit_logs`.
- Frontend component (`frontend/test/components/promotions.test.tsx`): trạng thái rỗng, retry giữ `Idempotency-Key` khi lỗi mạng ở tạo mới và kích hoạt.
- Browser E2E (`frontend/test/e2e/promotions.spec.ts`): luồng tạo, kích hoạt (bàn phím), ngừng áp dụng, lọc danh sách, từ chối sai quyền, kiểm tra 5 kích thước (`390/768/1024/1440/1920`) + `auditAccessibility`.
