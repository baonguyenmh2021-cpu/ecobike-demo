# UC21 & UC56 — Kiểm thử POS và duyệt giảm giá vượt mức

- Backend integration (`backend/test/pos-and-discount-exceptions.integration.test.cjs`):
  - Đơn nháp POS không giữ kho, tồn tại sau khi đăng xuất/đăng nhập lại, từ chối nhân viên khác và `paid: false` (`409`).
  - Hoàn tất bán hàng tại quầy với `UC23` khuyến mãi, tiền mặt (`CASH`) và chuyển khoản (`BANK_TRANSFER`), xuất kho theo số khung `vehicle_units` (`DELIVERED`), bút toán `stock_movements`, `payments`, `cash_transactions`, phát hành chứng từ `UC22` và replay idempotent.
  - `UC56`: cấu hình ngưỡng giảm giá, chặn thu tiền khi chưa duyệt, từ chối tự duyệt/sai vai trò (`403`), vô hiệu hóa khi báo giá thay đổi (`409`), Owner duyệt một lần trước thu tiền, chặn tái sử dụng/duyệt sau khi đã chốt đơn, và rollback toàn bộ khi lỗi `audit_logs`.
- Frontend component (`frontend/test/components/pos-and-discount-exceptions.test.tsx`): luồng `PosPage` & `DiscountExceptionDetailPage`, giữ `Idempotency-Key` khi retry lỗi mạng.
- Browser E2E (`frontend/test/e2e/pos-and-discount-exceptions.spec.ts`): luồng liên hoàn `UC21 nháp -> UC56 Owner duyệt -> UC21 hoàn tất + hóa đơn` trên 5 kích thước (`390/768/1024/1440/1920`), kiểm tra `auditAccessibility` (0 lỗi axe), chụp ảnh xác minh và từ chối vai trò không hợp lệ.
